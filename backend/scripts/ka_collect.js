#!/usr/bin/env node
/**
 * ka_collect.js — fast collection for MANUAL REVIEW (no LLM).
 * ─────────────────────────────────────────────────────────────────────
 * Runs the normal ingesters — the same code the scheduler runs — inside
 * llmProvider.withCollectOnly(), so every post is fetched, de-duplicated,
 * media-archived, keyword-gated and location-mapped exactly as usual, but its
 * analysis is left `pending` instead of waiting ~1 min per post on Ollama.
 * The posts are then read by a human (scripts/ka_review_queue.js) and their
 * verdicts written by scripts/ka_apply_review.js.
 *
 * ⚠ STOP THE BACKEND (npm start) BEFORE RUNNING THIS AND UNTIL THE REVIEW IS
 *   APPLIED. Its retry loop analyses every `pending` post with the model, which
 *   is exactly what this workflow replaces.
 *
 *   node scripts/ka_collect.js                       profiles + mentions + keywords
 *   node scripts/ka_collect.js --profile-limit 60    more posts per profile (default 40)
 *   node scripts/ka_collect.js --days 30             profile-post lookback (default 30; the live scanner uses 1)
 *   node scripts/ka_collect.js --only profiles       (or mentions / keywords)
 *   node scripts/ka_collect.js --keyword-platform x  keyword search platform (default x; 'all' = every platform)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Source = require('../src/models/Source');
const Content = require('../src/models/Content');
const Grievance = require('../src/models/Grievance');
const { withCollectOnly } = require('../src/services/llmProvider');
const { scanSourceOnce } = require('../src/services/monitorService');
const { fetchAllGrievances, fetchKeywordGrievances } = require('../src/services/grievanceService');

const argv = process.argv.slice(2);
const val = (f, d) => { const i = argv.indexOf(`--${f}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const ONLY = val('only', null);
const PROFILE_LIMIT = Number(val('profile-limit', '40')) || 40;
// The live scanner keeps only the last day (it runs every few minutes); a one-off
// collection needs the whole window the API returns.
const DAYS = Number(val('days', '30')) || 30;
const KW_PLATFORM = val('keyword-platform', 'x');

const pendingCounts = async () => ({
    profile_posts: await Content.countDocuments({ analysis_status: 'pending' }),
    mentions_and_keywords: await Grievance.countDocuments({ analysis_status: 'pending' }),
});

async function main() {
    await connectDB();
    const before = await pendingCounts();
    console.log(`[ka_collect] pending before: ${JSON.stringify(before)}`);
    const t0 = Date.now();

    await withCollectOnly(async () => {
        if (!ONLY || ONLY === 'profiles') {
            const sources = await Source.find({ is_active: true });
            console.log(`\n[ka_collect] PROFILES: ${sources.length} sources, up to ${PROFILE_LIMIT} posts each, last ${DAYS} days`);
            for (const [i, s] of sources.entries()) {
                try {
                    await scanSourceOnce(s, { limit: PROFILE_LIMIT, days: DAYS });
                    await Source.updateOne({ id: s.id }, { last_checked: new Date() });
                    console.log(`  ${String(i + 1).padStart(2)}/${sources.length} ${s.platform} ${s.identifier}`);
                } catch (err) {
                    console.warn(`  ${String(i + 1).padStart(2)}/${sources.length} ${s.platform} ${s.identifier} FAILED: ${err.message}`);
                }
            }
        }
        if (!ONLY || ONLY === 'mentions') {
            console.log('\n[ka_collect] MENTIONS of the tracked grievance accounts');
            const r = await fetchAllGrievances();
            console.log(`  new mentions: ${r.newGrievances}`);
        }
        if (!ONLY || ONLY === 'keywords') {
            const plat = KW_PLATFORM === 'all' ? null : KW_PLATFORM;
            // --kw-file f.json [--kw-part i/n]: only these keywords (a JSON array,
            // or an object of arrays), optionally the i-th of n slices so several
            // collectors can run side by side.
            let only = null;
            const kwFile = val('kw-file', null);
            if (kwFile) {
                const raw = JSON.parse(require('fs').readFileSync(kwFile, 'utf8'));
                only = Array.isArray(raw) ? raw : Object.values(raw).flat();
                const part = val('kw-part', null);
                if (part) {
                    const [i, n] = part.split('/').map(Number);
                    only = only.filter((_, idx) => idx % n === i - 1);
                }
            }
            console.log(`\n[ka_collect] KEYWORDS (${plat || 'all platforms'})${only ? ` - ${only.length} selected` : ''}`);
            await fetchKeywordGrievances(plat, only ? { only } : {});
        }
    });

    const after = await pendingCounts();
    const total = after.profile_posts + after.mentions_and_keywords;
    console.log(`\n[ka_collect] done in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    console.log(`[ka_collect] pending for review now: ${JSON.stringify(after)}  (total ${total})`);
    console.log(total >= 500 ? '[ka_collect] ≥500 posts ready for review.' : `[ka_collect] ${500 - total} short of 500 — re-run with --profile-limit 80, or --keyword-platform all.`);
    await mongoose.disconnect();
    process.exit(0);
}

main().catch(async (err) => {
    console.error('[ka_collect] failed:', err);
    try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
    process.exit(1);
});
