// Offline test of the Mentions search words and the YouTube channel tracking: no network, no database.
// Usage: node scripts/test_mentions_search_and_channels.js
const path = require('path');
const src = path.join(__dirname, '..', 'src');
for (const k of ['KEYWORD_YT_CHANNELS', 'KEYWORD_YT_CHANNEL_MINUTES', 'KEYWORD_YT_LOOKBACK_DAYS']) delete process.env[k];
const out = (s) => process.stdout.write(`${s}\n`);
for (const m of ['log', 'warn', 'error']) console[m] = () => {};

const youtube = require(path.join(src, 'services/youtube.service'));
const channelsApi = require(path.join(src, 'services/youtubeChannelService'));
const Keyword = require(path.join(src, 'models/Keyword'));
const Grievance = require(path.join(src, 'models/Grievance'));
const service = require(path.join(src, 'services/grievanceService'));
const { __testables: { buildListQuery } } = require(path.join(src, 'controllers/grievanceController'));

let bad = 0;
const ok = (name, cond, detail) => { if (!cond) bad += 1; out(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  -- ${JSON.stringify(detail)}`}`); };

// Evaluate only the text conditions of the query, the way MongoDB would.
const textOf = (cond) => cond['content.text'] && (cond['content.text'].$regex || cond['content.text']);
const finds = async (params, text) => (await buildListQuery(params)).$and
    .filter((g) => g.$or && g.$or.some(textOf))
    .every((g) => g.$or.some((c) => textOf(c) && textOf(c).test(text)));

(async () => {
    const title = 'పవన్,వంగవీటి జోలికొస్తే ఎవడైనా చీరేస్తాం..! | Janasena MLA Bolisetti Srinivas | Pawan | Vangaveeti';
    ok('1. words are found in any order', await finds({ search: 'Bolisetti srinivas MLA' }, title));
    ok('2. every word is needed', !(await finds({ search: 'Bolisetti Ramesh' }, title)));
    ok('3. a search also finds posts that do not name the leadership', await finds({ search: 'Bolisetti' }, 'Tadepalligudem MLA Bolisetti Srinivas visits a school'));
    ok('4. special characters are safe', await finds({ search: '@Bolisetti (MLA' }, 'x') === false);
    const plain = await buildListQuery({});
    ok('5. without a search the leadership filter still applies', JSON.stringify(plain.$and.map((g) => Object.keys(g))).includes('$or') && plain.$and.some((g) => g.$or && g.$or.some((c) => c.tagged_account)));

    const now = new Date().toISOString();
    const video = (id, t, publishedAt = now) => ({ id, title: t, description: '', publishedAt, channelTitle: 'News', channelId: 'C' });
    const videos = { good: video('good', title), off: video('off', 'cooking video'), old: video('old', title, '2026-01-01T00:00:00Z'), have: video('have', title) };
    let detailCalls = []; const saved = []; let refused = null; let asked = [];
    Grievance.aggregate = async () => [{ _id: 'gone' }, { _id: 'one' }, { _id: 'two' }];
    Grievance.find = () => ({ select: () => ({ lean: async () => [{ tweet_id: 'youtube: keyword:have ' }] }) });
    Grievance.findOne = async (f) => { saved.push(f.tweet_id); return {}; };
    Keyword.find = () => { const p = Promise.resolve([{ keyword: 'Bolisetti Srinivas' }]); p.lean = () => p; return p; };
    channelsApi.latestVideoIds = async (c) => { asked.push(c); const s = c === 'gone' ? 404 : refused; if (s) throw Object.assign(new Error('x'), { response: { status: s } }); return c === 'one' ? ['good', 'off', 'old'] : ['have', 'good']; };
    youtube.getVideoDetails = async (ids) => { detailCalls.push(ids); return ids.map((id) => videos[id]); };

    await service.fetchYoutubeChannelVideos();
    ok('6. a deleted channel does not stop the others', asked.join() === 'gone,one,two', asked);
    ok('7. details only for videos not stored yet, each once', detailCalls.length === 1 && detailCalls[0].join() === 'good,off,old', detailCalls);
    ok('8. only the recent video with a keyword is saved, under the same id as a search would use', saved.join() === 'youtube: keyword:good ', saved);
    asked = [];
    await service.fetchYoutubeChannelVideos();
    ok('9. not again within the hour', asked.length === 0, asked);
    process.env.KEYWORD_YT_CHANNEL_MINUTES = '0.00001'; await new Promise((r) => setTimeout(r, 5)); detailCalls = [];
    await service.fetchYoutubeChannelVideos();
    ok('10. videos already checked are not looked up again', detailCalls.length === 0, detailCalls);
    refused = 429; asked = []; await new Promise((r) => setTimeout(r, 5));
    await service.fetchYoutubeChannelVideos();
    ok('11. a used-up quota ends the scan', asked.join() === 'gone,one', asked);

    out(bad ? `\n${bad} failed` : '\nall passed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
