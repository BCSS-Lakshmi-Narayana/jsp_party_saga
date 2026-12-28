#!/usr/bin/env node
/**
 * Fetch the X and YouTube posts of missed days with the DIRECT keys (RAPIDAPI_KEY, YOUTUBE_API_KEY),
 * for when BluGate refuses their search. Facebook is left to the server.
 *
 * Uses the app's own collectors, so duplicates and off-topic posts are skipped as usual. Posts are
 * saved at once as 'pending'; the running backend analyses them within its normal retry rounds.
 *
 *   node scripts/catch_up_direct.js --check     one X and one YouTube search, saves nothing
 *   node scripts/catch_up_direct.js             last 7 days: YouTube, X mentions, X keywords
 *   node scripts/catch_up_direct.js --only youtube        (or mentions / xkeywords)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const missing = ['MONGODB_URI', 'RAPIDAPI_KEY', 'YOUTUBE_API_KEY'].filter((k) => !process.env[k]);
if (missing.length) { console.log(`Not set in backend/.env: ${missing.join(', ')}`); process.exit(1); }
// For this process only: straight to the providers, never through BluGate.
process.env.BLUGATE_FALLBACK_ENABLED = 'true';
process.env.BLUGATE_API_KEY = '';       // empty, not deleted: a later dotenv load would fill it in again

const mongoose = require('mongoose');
const Grievance = require('../src/models/Grievance');
const GrievanceSource = require('../src/models/GrievanceSource');
const Keyword = require('../src/models/Keyword');
const youtube = require('../src/services/youtube.service');
const xService = require('../src/services/rapidApiXService');
const { withCollectOnly } = require('../src/services/llmProvider');
const { fetchKeywordGrievances, __private: { upsertXGrievancesForSource } } = require('../src/services/grievanceService');
const { groups } = require('../src/data/active_keywords.json');

const DAYS = 7;
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const day = (back) => new Date(Date.now() - back * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
const since = day(DAYS);
const reason = (e) => `${e.response?.status || ''} ${e.response?.data?.error?.message || e.response?.data?.message || e.message}`.trim().slice(0, 200);

const check = async () => {
    const q = 'Bolisetti Srinivas';
    const publishedAfter = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString();
    try {
        const v = await youtube.searchVideos(q, { publishedAfter });
        console.log(`CHECK YouTube: OK, ${v.length} videos for "${q}"; the missed video is ${v.some((x) => x.id === 'MCerETN4fvY') ? 'among them' : 'NOT among them'}`);
    } catch (e) { console.log(`CHECK YouTube: FAILED ${reason(e)}`); }
    const t = await xService.searchTweetsPaged('Pawan Kalyan', { since, pages: 1 });
    console.log(`CHECK X: ${t.length ? `OK, ${t.length} posts` : 'FAILED, no posts (see the line above)'}`);
};

const youtubeKeywords = () => fetchKeywordGrievances('youtube', { first: [...groups.top10_leader_names, ...groups.pk_and_jsp_names] });

const xMentions = async () => {
    const sources = await GrievanceSource.find({ is_active: true, platform: 'x' });
    for (const s of sources) {
        const startedAt = new Date();
        try {
            const r = await upsertXGrievancesForSource(s, since, day(0), { catchUp: true });
            await GrievanceSource.updateOne({ id: s.id }, { $inc: { total_grievances: r.newCount }, $set: { last_fetched: startedAt, ...(r.fetchOk ? { last_fetch_ok: startedAt } : {}) } });
            console.log(`MENTIONS ${s.handle}: ${r.newCount} new of ${r.totalFetched}${r.fetchOk ? '' : ' (not complete)'}`);
        } catch (e) { console.log(`MENTIONS ${s.handle}: FAILED ${reason(e)}`); }
    }
};

const xKeywords = async () => {
    // One paid search per keyword, newest first, instead of @kw, #kw and kw.
    const wanted = new Set((await Keyword.find({ is_active: true })).map((k) => {
        const base = k.keyword.trim().replace(/^[@#]+/, '').trim();
        return k.keyword.trim().startsWith('#') ? `#${base}` : base;
    }));
    xService.searchTweets = async (q) => (wanted.has(q) ? xService.searchTweetsPaged(q, { since, pages: 2 }) : []);
    await fetchKeywordGrievances('x');
};

(async () => {
    if (process.argv.includes('--check')) { await check(); process.exit(0); }
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });
    const startId = mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 1);
    await withCollectOnly(() => Promise.all([
        !only || only === 'youtube' ? youtubeKeywords() : null,
        (async () => {
            if (!only || only === 'mentions') await xMentions();
            if (!only || only === 'xkeywords') await xKeywords();
        })(),
    ]));
    const saved = await Grievance.aggregate([{ $match: { _id: { $gt: startId }, platform: { $in: ['x', 'youtube'] } } }, { $group: { _id: '$platform', n: { $sum: 1 } } }]);
    console.log(`DONE. Saved: ${saved.map((s) => `${s._id} ${s.n}`).join(', ') || 'nothing new'}`);
    console.log(`Missed video in the app: ${await Grievance.exists({ tweet_id: /MCerETN4fvY/ }) ? 'yes' : 'no'}`);
    process.exit(0);
})().catch((e) => { console.log(`FAILED ${reason(e)}`); process.exit(1); });
