#!/usr/bin/env node
/**
 * Backfill X mentions missed while X search returned the new response layout
 * (3 Dec 2026 ~13:00 IST until the xLegacyAdapter fix). For every active X
 * mention source, searches `@handle since_time:… until_time:…` in fixed time
 * windows and pages each window to the end with the search cursor.
 *
 * Every mention goes through the normal save path (upsertXGrievancesForSource):
 * skip if already saved, handle/keyword check, media archive, analysis, location.
 * Saved mentions are then hand-reviewed like any new mention (ka_review_queue.js).
 *
 * Usage (cwd = backend/, BluGate keys on in .env):
 *   node scripts/backfill_x_mentions.js --dry          # search + count only, saves nothing
 *   node scripts/backfill_x_mentions.js                # save
 * Options:
 *   --since 2026-12-03T07:00:00Z   start (default: 3 Dec 07:00 UTC = 12:30 IST)
 *   --until <ISO>                  end (default: now)
 *   --window-hours 6               window size
 *   --max-pages 40                 page cap per window
 *   --handles @a,@b                only these sources
 *   --skip-analysis                save without the model pass (hand review re-runs it on apply)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const GrievanceSource = require('../src/models/GrievanceSource');
const Grievance = require('../src/models/Grievance');
const { searchMentions, __private: { upsertXGrievancesForSource } } = require('../src/services/grievanceService');

const arg = (name, def) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : def;
};
const DRY = process.argv.includes('--dry');
const SKIP_ANALYSIS = process.argv.includes('--skip-analysis');
const SINCE = new Date(arg('since', '2026-12-03T07:00:00Z'));
const UNTIL = new Date(arg('until', new Date().toISOString()));
const WINDOW_H = Number(arg('window-hours', 6));
const MAX_PAGES = Number(arg('max-pages', 40));
const ONLY = (arg('handles', '') || '').split(',').map((h) => h.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);

const unix = (d) => Math.floor(d.getTime() / 1000);
const fmt = (d) => d.toISOString().slice(0, 16).replace('T', ' ');

/** All mentions of `handle` in [from, to), paged to the end. */
const searchWindow = async (handle, from, to, stats) => {
    const clean = handle.replace(/^@/, '');
    const query = `@${clean} since_time:${unix(from)} until_time:${unix(to)}`;
    const found = new Map();
    let cursor = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const rows = await searchMentions(handle, 100, null, null, { query, cursor });
        stats.calls += 1;
        let added = 0;
        for (const r of rows) if (!found.has(r.tweet_id)) { found.set(r.tweet_id, r); added += 1; }
        cursor = rows.nextCursor;
        if (!cursor || !rows.pageEntries || added === 0) break;
        if (page === MAX_PAGES - 1) console.warn(`   ! page cap reached for ${handle} ${fmt(from)} → raise --max-pages or lower --window-hours`);
    }
    return [...found.values()];
};

(async () => {
    if (!(SINCE < UNTIL)) throw new Error(`--since (${SINCE.toISOString()}) must be before --until (${UNTIL.toISOString()})`);
    await connectDB();
    const sources = (await GrievanceSource.find({ is_active: true, platform: 'x' }).lean())
        .filter((s) => !ONLY.length || ONLY.includes(String(s.handle).replace(/^@/, '').toLowerCase()));
    console.log(`[backfill] ${DRY ? 'DRY RUN (nothing saved) ' : ''}${SKIP_ANALYSIS ? '[no model analysis] ' : ''}${fmt(SINCE)} → ${fmt(UNTIL)} UTC, ${WINDOW_H}h windows, sources: ${sources.map((s) => s.handle).join(', ')}`);

    const stats = { calls: 0 };
    const totals = [];
    for (const source of sources) {
        let found = 0; let fresh = 0; let saved = 0;
        for (let from = new Date(SINCE); from < UNTIL; from = new Date(from.getTime() + WINDOW_H * 3600e3)) {
            const to = new Date(Math.min(from.getTime() + WINDOW_H * 3600e3, UNTIL.getTime()));
            const mentions = await searchWindow(source.handle, from, to, stats);
            const existing = new Set((await Grievance.find({ tweet_id: { $in: mentions.map((m) => m.tweet_id) } }).select('tweet_id').lean()).map((g) => g.tweet_id));
            const toSave = mentions.filter((m) => !existing.has(m.tweet_id));
            found += mentions.length; fresh += toSave.length;
            let n = 0;
            if (!DRY && toSave.length) {
                // Same save path as the scheduler; it re-checks duplicates and filters by handle/keyword.
                const res = await upsertXGrievancesForSource(source, null, null, { searchMentionsFn: async () => toSave, ...(SKIP_ANALYSIS ? { analyzeFn: async () => null } : {}) });
                n = res.newCount; saved += n;
            }
            console.log(`  ${source.handle.padEnd(16)} ${fmt(from)} → ${fmt(to)}  found ${String(mentions.length).padStart(3)}  new ${String(toSave.length).padStart(3)}${DRY ? '' : `  saved ${n}`}`);
        }
        totals.push({ handle: source.handle, found, new: fresh, saved: DRY ? '-' : saved });
        if (!DRY) await GrievanceSource.updateOne({ id: source.id }, { $inc: { total_grievances: saved } });
    }
    console.table(totals);
    console.log(`[backfill] API calls: ${stats.calls}${DRY ? '  (dry run: re-run without --dry to save)' : ''}`);
    await mongoose.disconnect();
    process.exit(0);
})().catch((e) => { console.error('[backfill] failed:', e); process.exit(1); });
