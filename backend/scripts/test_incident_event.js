/**
 * test_incident_event.js — the incident-event analysis (Mahesh Babu Foundation event).
 *
 *   node scripts/test_incident_event.js         no database: evidence check, verdict
 *                                               validation, prompt, report aggregation
 *   node scripts/test_incident_event.js --db    also: content lands in the event's data
 *                                               vertical, stays out of Chhattisgarh reads,
 *                                               and the backlog is analysed end to end.
 *                                               Uses a THROWAWAY database (<DB_NAME>_incident_selftest),
 *                                               dropped at the end — never the real one.
 *
 * The model is stubbed throughout: this checks what the code does with a reply,
 * not what the model says (that was checked separately on real items).
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const path = require('path');

// ── stub the LLM before anything loads it ───────────────────────────────────
let llmReply = { items: [] };
let llmFail = false;
const llmCalls = [];
const llmId = require.resolve(path.join(__dirname, '../src/services/llmProvider'));
require.cache[llmId] = {
    id: llmId, filename: llmId, loaded: true,
    exports: {
        chatJson: async (opts) => { llmCalls.push(opts); if (llmFail) throw new Error('model down'); return typeof llmReply === 'function' ? llmReply(opts) : llmReply; },
        withForcedProvider: async (provider, fn) => { llmCalls.push({ forced: provider }); return fn(); },
    },
};

const mongoose = require('mongoose');
const { hasEvidence, readBatch, buildPrompt, analyseEventBacklog, pendingItems, dataVerticalOf } = require('../src/services/eventIncidentAnalysisService');
const { incidentSummary } = require('../src/services/eventIncidentReportService');
const { currentVerticals, runWithVerticals } = require('../src/config/verticals');
const Content = require('../src/models/Content');
const Comment = require('../src/models/Comment');
const EventItemAnalysis = require('../src/models/EventItemAnalysis');

let failures = 0;
let passes = 0;
const check = (label, cond, detail) => {
    if (cond) { passes += 1; console.log(`  ok   ${label}`); } else { failures += 1; console.log(`  FAIL ${label}${detail !== undefined ? ` — got ${JSON.stringify(detail)}` : ''}`); }
};
const eq = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), got);

const EVENT = {
    id: 'evt-incident-selftest', name: 'MBF self-test', vertical: 'cg', data_vertical: 'ext',
    analysis: {
        mode: 'incident', subject: 'the Mahesh Babu Foundation', context: 'Heart surgeries for children.',
        categories: ['scam / misuse of funds', 'treatment / negligence', 'other'],
    },
};

/* ── 1. evidence check ─────────────────────────────────────────────────── */
const testEvidence = () => {
    console.log('\nEvidence check');
    check('romanised Telugu quote found', hasEvidence('trust lo intha scam haa', 'Odiyamma bob gaadi trust lo intha scam haa 🙄'));
    check('Telugu-script quote found', hasEvidence('ఇంత గోరంగా ఉంటుందా', 'మహేష్ బాబు ట్రస్ట్ లో ఇంత గోరంగా ఉంటుందా'));
    check('case and punctuation ignored', hasEvidence('Stop spreading FAKE news!', 'mahesh anna saved kids, stop spreading fake news'));
    check('80% of the words is enough', hasEvidence('trust intha scam', 'bob gaadi trust lo intha scam'));
    check('invented quote rejected', !hasEvidence('total fraud and theft', 'Mahesh Anna foundation saved 4000 kids'));
    check('empty quote rejected', !hasEvidence('', 'anything at all'));
    check('too-short quote rejected', !hasEvidence('ab', 'ab cd'));
};

/* ── 2. verdict validation ─────────────────────────────────────────────── */
const testReadBatch = async () => {
    console.log('\nVerdict validation (stubbed model)');
    const batch = [
        { text: 'Odiyamma bob gaadi trust lo intha scam haa 🙄' },
        { text: 'Mahesh Babu foundation doing surgeries again' },
        { text: 'MB Foundation cricket academy is a fraud' },
        { text: 'The doctors at the trust hospital ignored my child' },
        { text: 'Mahesh Anna foundation saved 4000+ kids, stop spreading fake news' },
        { text: 'skipped by the model' },
    ];
    llmCalls.length = 0;
    llmReply = { items: [
        { n: '1', about: 'true', sentiment: 'negative', category: 'scam / misuse of funds', severity: 'high', evidence: 'trust lo intha scam haa', summary: 'Calls the trust a scam', language: 'te' },
        { n: 2, about: true, sentiment: 'negative', category: 'scam / misuse of funds', severity: 'high', evidence: 'they stole the money', summary: 'x', language: 'en' },
        { n: 3, about: false, sentiment: 'negative', category: 'scam / misuse of funds', severity: 'high', evidence: 'is a fraud', summary: 'Another foundation', language: 'en' },
        { n: 4, about: true, sentiment: 'negative', category: 'hospital failure', severity: 'extreme', evidence: 'ignored my child', summary: 'Child ignored', language: 'en' },
        { n: 5, about: true, sentiment: 'supportive', category: 'scam / misuse of funds', severity: 'high', evidence: 'stop spreading fake news', summary: 'Defends it', language: 'en' },
    ] };
    const v = await readBatch(EVENT, batch);
    eq('grounded negative kept, with category and severity', [v[0].sentiment, v[0].category, v[0].severity, v[0].about], ['negative', 'scam / misuse of funds', 'high', true]);
    eq('invented evidence → neutral, no category/evidence', [v[1].sentiment, v[1].category, v[1].evidence, v[1].severity], ['neutral', null, null, 'low']);
    eq('not about the subject → neutral', [v[2].sentiment, v[2].about], ['neutral', false]);
    eq('unknown category → "other", unknown severity → low', [v[3].sentiment, v[3].category, v[3].severity], ['negative', 'other', 'low']);
    eq('supportive kept, no category, severity low', [v[4].sentiment, v[4].category, v[4].severity, v[4].evidence], ['supportive', null, 'low', 'stop spreading fake news']);
    check('item the model skipped → null (retried later)', v[5] === null, v[5]);
    check('runs on the local model (ollama forced)', llmCalls.some((c) => c.forced === 'ollama'), llmCalls);
    const call = llmCalls.find((c) => c.prompt);
    check('temperature 0', call && call.temperature === 0, call && call.temperature);

    llmReply = { nothing: true };
    const empty = await readBatch(EVENT, batch.slice(0, 2));
    eq('malformed reply → every item null', empty, [null, null]);

    const none = await analyseEventBacklog({ ...EVENT, analysis: { mode: 'none' } });
    eq('non-incident event is not analysed', none, { analysed: 0, failed: 0 });
};

/* ── 3. prompt ─────────────────────────────────────────────────────────── */
const testPrompt = () => {
    console.log('\nPrompt');
    const p = buildPrompt(EVENT, [{ n: 1, text: 'first item' }, { n: 2, text: 'second item' }]);
    check('names the subject', p.includes('Subject: the Mahesh Babu Foundation'));
    check('carries the background', p.includes('Background: Heart surgeries for children.'));
    check('lists the event\'s categories', EVENT.analysis.categories.every((c) => p.includes(`"${c}"`)));
    check('numbers the items', p.includes('[1] """first item"""') && p.includes('[2] """second item"""'));
    check('reply format uses placeholders, not filled defaults', p.includes('"sentiment":"<negative | neutral | supportive>"'));
    eq('data vertical of the event', dataVerticalOf(EVENT), 'ext');
    eq('data vertical falls back to the event\'s own', dataVerticalOf({ vertical: 'mh' }), 'mh');
};

/* ── 3b. all-words rules (scanner) ─────────────────────────────────────── */
const testMatchAll = () => {
    console.log('\nAll-words rules');
    const { matchAllRules, matchesAllWords } = require('../src/services/eventMonitorService');
    const rules = matchAllRules({ analysis: { mode: 'incident', match_all: ['mahesh babu scam', ' Mahesh  Babu Hospital '] } });
    eq('rules parsed to lower-case words', rules, [['mahesh', 'babu', 'scam'], ['mahesh', 'babu', 'hospital']]);
    check('all words, any order, any case', matchesAllWords('TRUST MUSUGU LO MAHESH BABU GADU CHESE SCAM', rules));
    check('second rule', matchesAllWords('Adhi mahesh babu dhi kaadhu andhra hospital valla', rules));
    check('one word missing → no match', !matchesAllWords('Mahesh Babu new film poster', rules));
    eq('ignored for a non-incident event', matchAllRules({ analysis: { mode: 'none', match_all: ['mahesh babu scam'] } }), []);
    check('no rules → no match', !matchesAllWords('mahesh babu scam', []));
};

/* ── 4. report aggregation (models stubbed) ────────────────────────────── */
const POSTS = [
    { id: 'p1', platform: 'x', author: 'Kittu', author_handle: 'kittu07045234', content_url: 'https://x.com/kittu07045234/status/1', text: 'trust lo intha scam haa #MBScam', published_at: new Date('2026-11-08T18:30:00Z'), engagement: { likes: 10, retweets: 4, comments: 2, views: 1000 } },
    { id: 'p2', platform: 'youtube', author: 'Fan Channel', author_handle: 'fanch', content_url: 'https://youtu.be/p2', text: 'Foundation saved 4000 kids', published_at: new Date('2026-11-07T10:00:00Z'), engagement: { likes: 50, views: 9000 } },
    { id: 'p3', platform: 'facebook', author: 'Page', author_handle: 'page', content_url: 'https://fb.com/p3', text: 'not analysed yet', published_at: new Date('2026-11-07T11:00:00Z'), engagement: {} },
    { id: 'p4', platform: 'x', author: 'Other', author_handle: 'other', content_url: 'https://x.com/other/status/4', text: 'MB Foundation cricket', published_at: new Date('2026-11-07T12:00:00Z'), engagement: {} },
];
const COMMENTS = [
    { comment_id: 'c1', content_id: 'p2', author_display_name: 'Angry Parent', text: 'they ignored my child', like_count: 50, published_at: new Date('2026-11-09T05:00:00Z') },
    { comment_id: 'c2', content_id: 'p1', author_display_name: 'Asker', text: 'is this true?', like_count: 1, published_at: new Date('2026-11-07T13:00:00Z') },
];
const ANALYSES = [
    { event_id: EVENT.id, item_type: 'post', item_id: 'p1', content_id: 'p1', platform: 'x', published_at: POSTS[0].published_at, about: true, sentiment: 'negative', category: 'scam / misuse of funds', severity: 'high', evidence: 'intha scam', summary: 'Scam' },
    { event_id: EVENT.id, item_type: 'post', item_id: 'p2', content_id: 'p2', platform: 'youtube', published_at: POSTS[1].published_at, about: true, sentiment: 'supportive', category: null, severity: 'low', evidence: 'saved 4000 kids', summary: 'Praise' },
    { event_id: EVENT.id, item_type: 'post', item_id: 'p4', content_id: 'p4', platform: 'x', published_at: POSTS[3].published_at, about: false, sentiment: 'neutral', category: null, severity: 'low', evidence: null, summary: 'Cricket' },
    { event_id: EVENT.id, item_type: 'comment', item_id: 'c1', content_id: 'p2', platform: 'youtube', published_at: COMMENTS[0].published_at, about: true, sentiment: 'negative', category: 'treatment / negligence', severity: 'medium', evidence: 'ignored my child', summary: 'Ignored' },
    { event_id: EVENT.id, item_type: 'comment', item_id: 'c2', content_id: 'p1', platform: 'x', published_at: COMMENTS[1].published_at, about: true, sentiment: 'neutral', category: null, severity: 'low', evidence: null, summary: 'Question' },
];

const testSummary = async () => {
    console.log('\nReport aggregation (stubbed models)');
    const seen = [];
    const chain = (rows, label) => (filter) => {
        seen.push({ label, verticals: currentVerticals(), filter });
        const lean = async () => rows;
        return { select: () => ({ lean }), lean };
    };
    const orig = { c: Content.find, m: Comment.find, a: EventItemAnalysis.find };
    Content.find = chain(POSTS, 'content');
    Comment.find = chain(COMMENTS, 'comment');
    EventItemAnalysis.find = chain(ANALYSES, 'analysis');
    try {
        // As a Chhattisgarh user's request would be scoped:
        const s = await runWithVerticals(['cg'], () => incidentSummary(EVENT));
        check('reads run in the event\'s data vertical (ext), not the user\'s', seen.length === 3 && seen.every((x) => JSON.stringify(x.verticals) === '["ext"]'), seen.map((x) => x.verticals));
        eq('collected', s.collected, { posts: 4, comments: 2, analysed: 5, pending: 1, not_about_subject: 1 });
        eq('post sentiment (off-subject post excluded)', s.sentiment.posts, { total: 2, negative: 1, neutral: 0, supportive: 1 });
        eq('comment sentiment', s.sentiment.comments, { total: 2, negative: 1, neutral: 1, supportive: 0 });
        eq('negative share', s.negative_share, 50);
        eq('by category', s.by_category.map((c) => [c.category, c.n]).sort(), [['scam / misuse of funds', 1], ['treatment / negligence', 1]]);
        eq('by severity', s.by_severity, { high: 1, medium: 1, low: 0 });
        eq('hashtags from negative items', s.hashtags, [{ tag: '#mbscam', n: 1 }]);
        eq('top negative post links to it', [s.top_negative_posts.length, s.top_negative_posts[0].url, s.top_negative_posts[0].score], [1, POSTS[0].content_url, 10 + 4 + 2 + 10]);
        eq('top negative comment links to its post', [s.top_negative_comments[0].author, s.top_negative_comments[0].post_url, s.top_negative_comments[0].likes], ['Angry Parent', POSTS[1].content_url, 50]);
        eq('amplifiers', s.amplifiers.map((a) => [a.handle, a.posts, a.views]), [['kittu07045234', 1, 1000]]);
        eq('supportive voices', s.top_supportive.map((x) => x.url || x.post_url), [POSTS[1].content_url]);
        check('days bucketed in IST (18:30 UTC 8 Nov = 9 Nov IST)', s.by_day.some((d) => d.day === '2026-11-09' && d.negative === 2), s.by_day);

        const started = await incidentSummary({ ...EVENT, start_date: new Date('2026-11-08T00:00:00+05:30') });
        eq('posts from before the event start are left out', [started.collected.posts, started.collected.comments, started.collected.analysed], [1, 1, 2]);
        const early = await incidentSummary({ ...EVENT, start_date: new Date('2026-11-08T00:00:00+05:30') }, { from: '2026-11-01' });
        eq('a "from" before the start still starts at the start', early.collected.posts, 1);

        const w = await incidentSummary(EVENT, { from: '2026-11-09', to: '2026-11-09' });
        eq('date window: collected', [w.collected.posts, w.collected.comments, w.collected.analysed, w.collected.pending], [1, 1, 2, 0]);
        eq('date window: negative share', w.negative_share, 100);
        eq('date window echoed', w.window, { from: '2026-11-09', to: '2026-11-09' });
    } finally {
        Content.find = orig.c; Comment.find = orig.m; EventItemAnalysis.find = orig.a;
    }
};

/* ── 5. against a throwaway database ───────────────────────────────────── */
const testDb = async () => {
    console.log('\nDatabase (throwaway)');
    const real = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : 'sanket';
    const dbName = `${real}_incident_selftest`;
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI, { dbName });
    if (mongoose.connection.db.databaseName !== dbName) throw new Error(`refusing to run: connected to ${mongoose.connection.db.databaseName}`);
    console.log(`  using database ${dbName}`);
    try {
        await mongoose.connection.db.dropDatabase();
        await Promise.all([Content.init(), Comment.init(), EventItemAnalysis.init()]);
        const { upsertEventContent } = require('../src/services/eventMonitorService');
        const payload = (id, text, at) => ({ content_url: `https://x.com/u/status/${id}`, text, author: 'U', author_handle: 'u', published_at: new Date(at), engagement: { likes: 1 } });

        // A Chhattisgarh post that also exists — must not be copied into ext.
        await upsertEventContent({ eventId: 'cg-event', platform: 'x', contentId: 'SHARED', payload: payload('SHARED', 'cg post', '2026-11-08T00:00:00Z'), vertical: 'cg' });
        const a = await upsertEventContent({ eventId: EVENT.id, platform: 'x', contentId: 'MB1', payload: payload('MB1', 'trust lo intha scam haa', '2026-11-08T10:00:00Z'), vertical: 'ext' });
        const b = await upsertEventContent({ eventId: EVENT.id, platform: 'x', contentId: 'MB2', payload: payload('MB2', 'Mahesh trust ignored my child', '2026-11-08T11:00:00Z'), vertical: 'ext' });
        const again = await upsertEventContent({ eventId: EVENT.id, platform: 'x', contentId: 'MB1', payload: payload('MB1', 'trust lo intha scam haa', '2026-11-08T10:00:00Z'), vertical: 'ext' });
        const shared = await upsertEventContent({ eventId: EVENT.id, platform: 'x', contentId: 'SHARED', payload: payload('SHARED', 'cg post', '2026-11-08T00:00:00Z'), vertical: 'ext' });
        eq('new posts stored in ext', [a.isNew, a.content.vertical, b.content.vertical], [true, 'ext', 'ext']);
        eq('re-scan updates, does not duplicate', [again.isNew, again.content && again.content.id], [false, a.content.id]);
        check('a post already in Chhattisgarh data is skipped, not moved', shared.skipped === true && !shared.content, shared);
        const cgRow = await runWithVerticals(['cg'], () => Content.findOne({ content_id: 'SHARED' }).lean());
        eq('the Chhattisgarh post is untouched', [cgRow.vertical, cgRow.event_ids], ['cg', ['cg-event']]);

        await Comment.create({ content_id: b.content.id, video_id: 'MB2', comment_id: 'MBC1', author_channel_id: 'x', author_display_name: 'Parent', text: 'same happened to us, they sent us back', like_count: 9, published_at: new Date('2026-11-08T12:00:00Z'), vertical: 'ext' });

        const cgSees = await runWithVerticals(['cg'], () => Content.countDocuments({ event_ids: EVENT.id }));
        eq('a Chhattisgarh-scoped read sees none of it', cgSees, 0);

        const pend = await pendingItems(EVENT, 10);
        eq('pending: newest post first, then comments', pend.map((p) => p.item_id), ['MB2', 'MB1', 'MBC1']);

        llmFail = true;
        const failed = await analyseEventBacklog(EVENT);
        eq('model down → nothing written, all left for next cycle', failed, { analysed: 0, failed: 3 });
        llmFail = false;

        llmReply = (opts) => {
            const n = (opts.prompt.match(/^\[\d+\]/gm) || []).length;
            return { items: Array.from({ length: n }, (_, i) => ({ n: i + 1, about: true, sentiment: 'negative', category: 'other', severity: 'medium', evidence: '', summary: 's' })) };
        };
        // Evidence '' → every verdict neutral; still stored, so not re-read.
        const done = await analyseEventBacklog(EVENT);
        eq('backlog analysed', done, { analysed: 3, failed: 0 });
        const rows = await runWithVerticals(['ext'], () => EventItemAnalysis.find({ event_id: EVENT.id }).lean());
        eq('verdicts stored in ext, ungrounded → neutral', rows.map((r) => [r.vertical, r.sentiment]).sort(), [['ext', 'neutral'], ['ext', 'neutral'], ['ext', 'neutral']]);
        eq('nothing left pending', (await pendingItems(EVENT, 10)).length, 0);

        const s = await runWithVerticals(['cg'], () => incidentSummary(EVENT));
        eq('report over the real collections', [s.collected.posts, s.collected.comments, s.collected.analysed, s.collected.pending], [2, 1, 3, 0]);
    } finally {
        await mongoose.connection.db.dropDatabase().catch(() => {});
        await mongoose.disconnect();
    }
};

(async () => {
    testEvidence();
    await testReadBatch();
    testPrompt();
    testMatchAll();
    await testSummary();
    if (process.argv.includes('--db')) await testDb();
    else console.log('\n  (run with --db to also check storage against a throwaway database)');
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
})().catch(async (err) => {
    console.error('test crashed:', err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
