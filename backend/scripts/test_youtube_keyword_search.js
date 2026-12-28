// Offline test of the YouTube keyword search in grievanceService: no network, no database.
// Usage: node scripts/test_youtube_keyword_search.js
const path = require('path');
const src = path.join(__dirname, '..', 'src');
delete process.env.KEYWORD_YT_INTERVAL_MINUTES;
delete process.env.KEYWORD_YT_LOOKBACK_DAYS;

const out = (s) => process.stdout.write(`${s}\n`);
for (const m of ['log', 'warn', 'error']) console[m] = () => {};

const youtube = require(path.join(src, 'services/youtube.service'));
const Keyword = require(path.join(src, 'models/Keyword'));
const Grievance = require(path.join(src, 'models/Grievance'));
const service = require(path.join(src, 'services/grievanceService'));

let keywords = [];
let searches = [];
let stamped = [];
let saved = [];
let answer = () => [];
youtube.searchVideos = async (q, opts = {}) => { searches.push({ q, ...opts }); return answer(q); };
Keyword.find = () => { const p = Promise.resolve(keywords); p.lean = () => p; p.select = () => p; p.sort = () => p; return p; };
Keyword.updateOne = async (f, u) => { stamped.push(f._id); keywords.find((k) => k._id === f._id).yt_searched_at = u.$set.yt_searched_at; };
Grievance.findOne = async (f) => { saved.push(f.tweet_id.match(/keyword:(\S+)/)[1]); return {}; };   // "already saved": stop before analysis

const HOUR = 3600 * 1000;
const kw = (_id, keyword, hoursAgo) => ({ _id, keyword, yt_searched_at: hoursAgo == null ? null : new Date(Date.now() - hoursAgo * HOUR) });
const fail = (props) => { throw Object.assign(new Error('failed'), props); };
const run = async (list, fn, opts) => { keywords = list; searches = []; stamped = []; saved = []; answer = fn; await service.fetchKeywordGrievances('youtube', opts); };
let bad = 0;
const ok = (name, cond, detail) => { if (!cond) bad += 1; out(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  -- ${JSON.stringify(detail)}`}`); };

(async () => {
    const video = { id: 'MCerETN4fvY', title: 'పవన్,వంగవీటి జోలికొస్తే ఎవడైనా చీరేస్తాం..! | Janasena MLA Bolisetti Srinivas | Pawan | Vangaveeti', description: '', publishedAt: new Date().toISOString(), channelTitle: 'News' };

    await run([kw(1, 'Bolisetti Srinivas')], () => [video, { ...video, id: 'other', title: 'cooking video' }]);
    ok('1. one search per keyword, without @ or #', searches.length === 1 && searches[0].q === 'Bolisetti Srinivas', searches);
    const days = (Date.now() - new Date(searches[0].publishedAfter)) / (24 * HOUR);
    ok('2. only the last 7 days, newest first', Math.abs(days - 7) < 0.01, days);
    ok('3. the reported video reaches saving, an unrelated one does not', saved.join() === 'MCerETN4fvY', saved);

    await run([kw(1, 'a', 3), kw(2, 'b', 1), kw(3, 'c', 9), kw(4, '#d')], () => []);
    ok('4. longest ago first, searched in the last 2 hours skipped', searches.map((s) => s.q).join() === 'd,c,a', searches);
    ok('5. the time of each search is saved', stamped.join() === '4,3,1', stamped);

    const list = [kw(1, 'a'), kw(2, 'b'), kw(3, 'c')];
    await run(list, (q) => (q === 'b' ? fail({ response: { status: 429 } }) : []));
    ok('6. a 429 ends the round', searches.map((s) => s.q).join() === 'a,b' && stamped.join() === '1', searches);
    await run(list, () => []);
    ok('7. the next round continues where it stopped', searches.map((s) => s.q).join() === 'b,c', searches);

    await run([kw(1, 'a'), kw(2, 'b')], () => fail({ code: 'BLUGATE_NOT_CONFIGURED' }));
    ok('8. missing credentials end the round and mark nothing as searched', searches.length === 1 && !stamped.length, searches);
    await run([kw(1, 'a'), kw(2, 'b')], (q) => (q === 'a' ? fail({ response: { status: 500 } }) : []));
    ok('9. any other error only skips that keyword', searches.length === 2 && stamped.join() === '2', searches);

    await run([kw(1, 'a', 0), kw(2, 'b', 0)], () => [], { only: ['b', 'a'] });
    ok('10. keywords chosen by the caller are all searched, in that order', searches.map((s) => s.q).join() === 'b,a', searches);

    out(bad ? `\n${bad} failed` : '\nall passed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
