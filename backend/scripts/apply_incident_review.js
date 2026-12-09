/**
 * apply_incident_review.js — write hand-reviewed verdicts for an incident event.
 * ─────────────────────────────────────────────────────────────────────
 * The local model misreads incident threads like the Mahesh Babu Foundation one:
 * most replies are ANGRY but DEFEND the subject (anger at the person who attacked
 * it), and it scores them negative or "not about it". So items are read by hand
 * (scripts/incident_review_queue.js lists the ones still to read) and their
 * verdicts saved as a reviews file in scripts/incident_reviews/. This script
 * checks the file and writes it.
 *
 * Written with model 'manual-review': the analysis loop only reads items that
 * have no verdict, so it never overwrites these, and the queue skips them.
 *
 *   node scripts/apply_incident_review.js --file scripts/incident_reviews/mbf_2026-11-10.json            # dry run
 *   node scripts/apply_incident_review.js --file scripts/incident_reviews/mbf_2026-11-10.json --apply    # write
 *
 * Reviews file: { "event": "<event name>", "items": [ { item_type: "post"|"comment", item_id,
 *   about, sentiment: "negative"|"neutral"|"supportive", category, severity: "low"|"medium"|"high",
 *   evidence (word-for-word from the item; null when neutral), summary, language } ] }
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Event = require('../src/models/Event');
const Content = require('../src/models/Content');
const Comment = require('../src/models/Comment');
const EventItemAnalysis = require('../src/models/EventItemAnalysis');
const { runWithVerticals } = require('../src/config/verticals');

const MODEL = 'manual-review';
const SENTIMENTS = ['negative', 'neutral', 'supportive'];
const SEVERITIES = ['low', 'medium', 'high'];

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const label = (r) => (!r ? 'none' : r.about === false ? 'not about it' : r.sentiment);
const tally = (rows) => rows.reduce((o, r) => { const k = label(r); o[k] = (o[k] || 0) + 1; return o; }, {});

const main = async () => {
    const file = arg('--file');
    if (!file) throw new Error('give the reviews file: --file scripts/incident_reviews/<name>.json');
    const apply = process.argv.includes('--apply');
    const reviews = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
    const rows = reviews.items || [];

    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI, dbName ? { dbName } : undefined);
    const event = await runWithVerticals(['cg'], () => Event.findOne({ name: reviews.event }));
    if (!event) throw new Error('event not found: ' + reviews.event);
    const cats = new Set(event.analysis?.categories || []);
    const v = event.data_vertical || event.vertical || 'cg';

    await runWithVerticals([v], async () => {
        const before = new Map((await EventItemAnalysis.find({ event_id: event.id }).lean()).map((a) => [`${a.item_type}:${a.item_id}`, a]));
        const problems = [];
        const ready = [];
        for (const r of rows) {
            const where = `${r.item_type} ${r.item_id}`;
            const item = r.item_type === 'post'
                ? await Content.findOne({ id: r.item_id }).select('id platform text published_at').lean()
                : await Comment.findOne({ comment_id: r.item_id }).select('content_id text published_at').lean();
            if (!item) { problems.push(`${where}: not found`); continue; }
            if (!SENTIMENTS.includes(r.sentiment)) problems.push(`${where}: sentiment "${r.sentiment}"`);
            if (r.sentiment !== 'neutral' && r.about !== false) {
                if (!r.evidence) problems.push(`${where}: ${r.sentiment} without evidence`);
                else if (!String(item.text || '').includes(r.evidence)) problems.push(`${where}: evidence not word-for-word: "${r.evidence}"`);
            }
            if (r.sentiment === 'negative' && cats.size && !cats.has(r.category)) problems.push(`${where}: category "${r.category}" not one of the event's`);
            if (r.sentiment === 'negative' && !SEVERITIES.includes(r.severity)) problems.push(`${where}: severity "${r.severity}"`);
            const parent = r.item_type === 'post' ? item : await Content.findOne({ id: item.content_id }).select('id platform').lean();
            ready.push({ r, item, parent });
        }
        if (problems.length) {
            console.log(`Not written — fix these in ${file}:\n  ` + problems.join('\n  '));
            process.exitCode = 1;
            return;
        }

        let changed = 0;
        for (const { r, item, parent } of ready) {
            const was = label(before.get(`${r.item_type}:${r.item_id}`));
            if (was !== label(r)) { changed += 1; console.log(`  ${was.padEnd(12)} → ${label(r).padEnd(12)} ${r.item_type} ${r.item_id}`); }
            if (!apply) continue;
            const negative = r.about !== false && r.sentiment === 'negative';
            // Raw collection write with the vertical named explicitly — the same filter the
            // analysis loop uses (it runs outside any vertical context). Through the model,
            // inside runWithVerticals, the scope plugin adds a second `vertical` condition
            // and an upsert of a NEW row fails ("path 'vertical' is matched twice").
            await EventItemAnalysis.collection.updateOne(
                { event_id: event.id, item_type: r.item_type, item_id: r.item_id, vertical: v },
                { $set: {
                    about: r.about !== false, sentiment: r.about === false ? 'neutral' : r.sentiment,
                    category: negative ? r.category : null, severity: negative ? r.severity : 'low',
                    evidence: r.about === false || r.sentiment === 'neutral' ? null : r.evidence,
                    summary: r.summary || '', language: r.language || null,
                    content_id: r.item_type === 'post' ? item.id : item.content_id,
                    platform: parent ? parent.platform : null, published_at: item.published_at,
                    model: MODEL, analyzed_at: new Date(), error: null, vertical: v,
                } },
                { upsert: true },
            );
        }
        console.log(`\n${rows.length} items in ${path.basename(file)} · ${changed} verdicts change`);
        console.log('before:', JSON.stringify(tally(rows.map((r) => before.get(`${r.item_type}:${r.item_id}`) || null))));
        console.log('after: ', JSON.stringify(tally(rows)));
        console.log(apply ? '\nWritten.' : '\nDry run — nothing written. Re-run with --apply.');
    });
    await mongoose.disconnect();
};

main().catch(async (err) => {
    console.error('[apply-incident-review] failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
