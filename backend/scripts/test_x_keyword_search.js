// Offline test of the X keyword search, its paging and the save-first path: no network, no database.
// Usage: node scripts/test_x_keyword_search.js
const path = require('path');
const src = path.join(__dirname, '..', 'src');
for (const k of ['KEYWORD_X_INTERVAL_MINUTES', 'KEYWORD_X_LOOKBACK_DAYS', 'KEYWORD_X_MAX_PAGES']) delete process.env[k];

const out = (s) => process.stdout.write(`${s}\n`);
for (const m of ['log', 'warn', 'error']) console[m] = () => {};

const blugate = require(path.join(src, 'services/blugateClient'));
const xService = require(path.join(src, 'services/rapidApiXService'));
const Keyword = require(path.join(src, 'models/Keyword'));
const Grievance = require(path.join(src, 'models/Grievance'));
const Counter = require(path.join(src, 'models/Counter'));
const service = require(path.join(src, 'services/grievanceService'));
const realPaged = xService.searchTweetsPaged;

const HOUR = 3600 * 1000;
let keywords = [];
let searches = [];
let stamped = [];
let saved = [];
let stored = [];
let answer = () => [];
xService.searchTweetsPaged = async (q, opts) => { searches.push({ q, ...opts }); const posts = answer(q); await opts.onPage(posts); return posts; };
Keyword.find = () => { const p = Promise.resolve(keywords); p.lean = () => p; return p; };
Keyword.updateOne = async (f, u) => { stamped.push(f._id); keywords.find((k) => k._id === f._id).x_searched_at = u.$set.x_searched_at; };
Grievance.findOne = async (f) => (f.tweet_id.$in.some((id) => stored.includes(id)) ? {} : null);
Grievance.prototype.save = async function save() { saved.push(this); };
Counter.findOneAndUpdate = async () => ({ seq: 1 });

const kw = (_id, keyword, hoursAgo) => ({ _id, keyword, x_searched_at: hoursAgo == null ? null : new Date(Date.now() - hoursAgo * HOUR) });
const post = (id, text = 'Janasena leader Pawan Kalyan meets farmers') => ({ id, text, created_at: new Date().toISOString(), author_handle: 'someone' });
const failed = (props, posts = []) => Object.assign(posts, { error: Object.assign(new Error('failed'), props) });
const run = async (list, fn, opts) => { keywords = list; searches = []; stamped = []; saved = []; answer = fn; return service.fetchKeywordGrievances('x', opts); };
let bad = 0;
const ok = (name, cond, detail) => { if (!cond) bad += 1; out(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  -- ${JSON.stringify(detail)}`}`); };

(async () => {
    await run([kw(1, 'Pawan Kalyan'), kw(2, '#PawanKalyan'), kw(3, 'Janasena')], () => []);
    ok('1. one search per keyword: exact words, hashtag, single word', searches.map((s) => s.q).join() === '"Pawan Kalyan",#PawanKalyan,Janasena', searches);
    ok('2. the first search reads back 7 days', Math.abs(Date.now() - searches[0].stopBefore - 7 * 24 * HOUR) < 5000, searches[0]);

    await run([kw(1, 'Janasena', 5)], () => []);
    ok('3. later searches read back to the last one, plus an hour', Math.abs(Date.now() - searches[0].stopBefore - 6 * HOUR) < 5000, searches[0]);

    await run([kw(1, 'a', 3), kw(2, 'b', 0.5), kw(3, 'c', 9), kw(4, '#d')], () => []);
    ok('4. longest ago first, searched within the hour skipped', searches.map((s) => s.q).join() === '#d,c,a' && stamped.join() === '4,3,1', searches);

    stored = ['11', 'x:keyword:12'];
    await run([kw(1, 'Janasena'), kw(2, 'Pawan Kalyan')], () => [post('10'), post('11'), post('12'), post('13', 'cooking video')]);
    ok('5. a post is saved once, also when a tagged account saved it first; unrelated ones are not', saved.map((g) => g.tweet_id).join() === 'x:keyword:10', saved.map((g) => g.tweet_id));
    ok('6. it is saved without waiting for its label', saved[0].analysis_status === 'pending', saved[0].analysis_status);
    stored = [];

    const list = [kw(1, 'a'), kw(2, 'b'), kw(3, 'c')];
    await run(list, (q) => (q === 'b' ? failed({ response: { status: 429 } }, [post('20')]) : []));
    ok('7. a refused search ends the round but keeps the posts it found', searches.length === 2 && stamped.join() === '1' && saved.length === 1, { searches, stamped });
    await run(list, () => []);
    ok('8. the next round continues where it stopped', searches.map((s) => s.q).join() === 'b,c', searches);
    await run([kw(1, 'a'), kw(2, 'b')], (q) => (q === 'a' ? failed({ response: { status: 500 } }) : []));
    ok('9. any other error only leaves that keyword for the next round', searches.length === 2 && stamped.join() === '2', stamped);

    searches = [];
    keywords = [];
    await service.fetchKeywordGrievances('x', { skipX: true });
    ok('10. no keywords, no searches', searches.length === 0);

    // Paging: 2 posts a page, each page one day older.
    let calls = 0;
    let failAt = 99;
    blugate.call = async (platform, { params }) => {
        const page = params.cursor ? Number(params.cursor) : 0;
        calls += 1;
        if (page === failAt) throw Object.assign(new Error('no'), { response: { status: 500 } });
        const at = new Date(Date.now() - page * 24 * HOUR).toUTCString();
        const tweet = (n) => ({ entryId: `tweet-${page}${n}`, content: { itemContent: { tweet_results: { result: { __typename: 'Tweet', rest_id: `${page + 1}${n}`, core: { user_results: { result: { legacy: { screen_name: 'a', name: 'A' } } } }, legacy: { id_str: `${page + 1}${n}`, full_text: 'x', created_at: at } } } } } });
        return { data: { result: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [tweet(0), tweet(1), { entryId: `cursor-bottom-${page}`, content: { cursorType: 'Bottom', value: String(page + 1) } }] }] } } } };
    };
    const until = await realPaged('q', { pages: 40, stopBefore: new Date(Date.now() - 2.5 * 24 * HOUR) });
    ok('11. pages are read until they are older than the last search', calls === 4 && until.length === 8 && !until.capped, { calls, n: until.length });
    calls = 0;
    const sizes = [];
    const capped = await realPaged('q', { pages: 3, onPage: async (posts) => { sizes.push(posts.length); } });
    ok('12. every page is handed over as it arrives; a reached page limit is reported', calls === 3 && sizes.join() === '2,2,2' && capped.capped === true, { calls, sizes, capped: capped.capped });
    failAt = 1;
    const broken = await realPaged('q', { pages: 3 });
    ok('13. a failed page is reported, the pages before it are kept', broken.length === 2 && broken.error?.response?.status === 500, broken.length);

    out(bad ? `\n${bad} failed` : '\nall passed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
