/**
 * incident_review_queue.js — what still needs a human read in an incident event.
 * ─────────────────────────────────────────────────────────────────────
 * Read-only. Lists every post and reply of the event (inside its window) that
 * has no manual verdict yet — either not analysed at all, or only read by the
 * model — with the post each reply answers, and writes them to a JSON file
 * ready to be judged and turned into a reviews file for apply_incident_review.js.
 *
 *   node scripts/incident_review_queue.js                       # Mahesh Babu Foundation event
 *   node scripts/incident_review_queue.js --event "<name>" --out queue.json
 *
 * Workflow: run this → judge each item (towards the event's subject; evidence
 * copied word-for-word) → save as scripts/incident_reviews/<event>_<date>.json →
 * node scripts/apply_incident_review.js --file <that file> [--apply].
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const mongoose = require('mongoose');
const Event = require('../src/models/Event');
const Content = require('../src/models/Content');
const Comment = require('../src/models/Comment');
const EventItemAnalysis = require('../src/models/EventItemAnalysis');
const { runWithVerticals } = require('../src/config/verticals');

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const EVENT_NAME = arg('--event', 'Mahesh Babu Foundation — negative posts & comments');
const OUT = arg('--out', `incident_review_queue_${new Date().toISOString().slice(0, 10)}.json`);
const MANUAL = 'manual-review';

const main = async () => {
    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI, dbName ? { dbName } : undefined);
    const event = await runWithVerticals(['cg'], () => Event.findOne({ name: EVENT_NAME }));
    if (!event) throw new Error('event not found: ' + EVENT_NAME);
    const v = event.data_vertical || event.vertical || 'cg';

    const queue = await runWithVerticals([v], async () => {
        const since = event.start_date ? { published_at: { $gte: event.start_date } } : {};
        const posts = await Content.find({ event_ids: event.id, ...since })
            .select('id content_id platform author_handle text content_url published_at engagement').sort({ published_at: 1 }).lean();
        const postTweetIds = new Set(posts.filter((p) => p.platform === 'x').map((p) => p.content_id));
        const postById = new Map(posts.map((p) => [p.id, p]));
        const comments = await Comment.find({ content_id: { $in: posts.map((p) => p.id) } })
            .select('comment_id content_id author_display_name text like_count published_at').sort({ published_at: 1 }).lean();
        const verdicts = new Map((await EventItemAnalysis.find({ event_id: event.id }).lean())
            .map((a) => [`${a.item_type}:${a.item_id}`, a]));
        const machine = (a) => (a ? { model: a.model, about: a.about, sentiment: a.sentiment, category: a.category } : null);

        const out = [];
        for (const p of posts) {
            const a = verdicts.get(`post:${p.id}`);
            if (a?.model === MANUAL) continue;
            out.push({
                item_type: 'post', item_id: p.id, platform: p.platform, author: p.author_handle, url: p.content_url,
                published_at: p.published_at, views: p.engagement?.views || 0, text: p.text, model_verdict: machine(a),
            });
        }
        for (const c of comments) {
            const a = verdicts.get(`comment:${c.comment_id}`);
            if (a?.model === MANUAL || postTweetIds.has(c.comment_id)) continue;   // the same tweet is reviewed as a post
            const parent = postById.get(c.content_id) || {};
            out.push({
                item_type: 'comment', item_id: c.comment_id, platform: parent.platform, author: c.author_display_name,
                published_at: c.published_at, likes: c.like_count || 0, text: c.text,
                reply_to: { item_id: parent.id, author: parent.author_handle, text: parent.text },
                model_verdict: machine(a),
            });
        }
        const reviewed = [...verdicts.values()].filter((a) => a.model === MANUAL).length;
        console.log(`${event.name}\n  posts ${posts.length} · replies ${comments.length} · reviewed by hand ${reviewed} · to review ${out.length}`);
        return out;
    });

    fs.writeFileSync(OUT, JSON.stringify({ event: event.name, subject: event.analysis?.subject, categories: event.analysis?.categories, generated_at: new Date().toISOString(), items: queue }, null, 1));
    console.log(`  written ${OUT}`);
    await mongoose.disconnect();
};

main().catch(async (err) => {
    console.error('[incident-review-queue] failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
