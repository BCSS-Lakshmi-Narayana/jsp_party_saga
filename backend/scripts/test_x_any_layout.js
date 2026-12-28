// X answers in layouts nobody has seen yet are still read; an answer that cannot be read is
// reported, and days missed that way are fetched later. Offline: nothing is sent or saved.
const assert = require('assert');
const fs = require('fs');
const written = [];
fs.writeFileSync = (f) => { written.push(String(f)); };
const { adaptXPayload } = require('../src/utils/xLegacyAdapter');
const { normalizeTweet } = require('../src/services/rapidApiXService');
const blugateClient = require('../src/services/blugateClient');

const ID = '2137407764767051854'; const QUOTED = '2137398352669278236'; const PARENT = '2137227377017278634'; // made 28 Dec 2026
const TIME = Date.parse('2026-12-28T04:38:16Z');
const TEXT = '@PawanKalyan పవన్ కళ్యాణ్ #JanaSena';
const IMG = 'https://pbs.twimg.com/amplify_video_thumb/1/img/a.jpg'; const LOW = 'https://video.twimg.com/v/320x568/a.mp4?tag=1'; const HIGH = 'https://video.twimg.com/v/1080x1920/a.mp4?tag=1';

const layouts = {
    'renamed fields, author inside': { payload: { posts: [{
        postId: ID, postText: TEXT, likeCount: 4, repostCount: 1, replyCount: 2, inReplyToStatusId: PARENT, inReplyToUserId: '18',
        user: { id: '7', handle: 'fan', displayName: 'Fan', followers: 30 }, mentions: [{ id: '18', handle: 'PawanKalyan' }],
        attachments: [{ kind: 'video', thumb: IMG, files: [{ src: LOW }, { src: HIGH }] }],
        quotedPost: { postId: QUOTED, postText: 'quoted', user: { id: '8', handle: 'other' } },
    }], paging: { nextCursor: 'NEXT' } } },
    'posts keyed by id, author only in the link': { result: { tweets: { [ID]: {
        id: ID, content: { text: TEXT }, permalink: `https://x.com/fan/status/${ID}`, name: 'Fan', stats: { likes: 4, shares: 1, comments: 2 }, author: { name: 'Fan', followers_count: 30 },
        reply_to: { id: PARENT, username: 'PawanKalyan' }, media: [{ image: IMG, video: { variants: [{ url: HIGH, bitrate: 9 }, { url: LOW, bitrate: 1 }] } }],
        quoted_tweet: { id: QUOTED, content: { text: 'quoted' }, permalink: `https://x.com/other/status/${QUOTED}` },
    } } }, cursor: { top: 'PREV', bottom: 'NEXT' } },
    'deeply nested': { data: { search: { v9: { blocks: [{ kind: 'post', node: { wrap: {
        rest_id: ID, body: { full_text: TEXT }, counts: { favorite_count: 4, retweet_count: 1, reply_count: 2 },
        core: { user_results: { result: { rest_id: '7', core: { screen_name: 'fan', name: 'Fan' }, relationship_counts: { followers: 30 } } } },
        in_reply_to: { status_id: PARENT, screen_name: 'PawanKalyan' },
        media_entities: [{ media_info: { preview: IMG, variants: [{ url: LOW }, { url: HIGH }] } }],
        quoted_tweet_results: { result: { rest_id: QUOTED, body: { full_text: 'quoted' }, core: { user_results: { result: { core: { screen_name: 'other' } } } } } },
    } } }, { kind: 'cursor', cursorType: 'Bottom', value: 'NEXT' }] } } } },
};

const quiet = ['log', 'warn', 'error'].map((m) => [m, console[m]]);
const said = [];
quiet.forEach(([m]) => { console[m] = (x) => said.push(String(x)); });
const loud = () => quiet.forEach(([m, f]) => { console[m] = f; });

(async () => {
    for (const [name, layout] of Object.entries(layouts)) {
        const data = JSON.parse(JSON.stringify(layout));
        adaptXPayload(data, '/search');
        assert(!data.unreadable, name);
        const entries = data.result.timeline.instructions[0].entries;
        const posts = entries.filter((e) => /^tweet-/.test(e.entryId));
        assert.strictEqual(posts.length, 1, `${name}: the quoted post is not a result of its own`);
        assert.strictEqual(entries.find((e) => /bottom/.test(e.entryId)).content.value, 'NEXT', name);
        const t = posts[0].content.itemContent.tweet_results.result;
        const l = t.legacy;
        assert.deepStrictEqual([l.id_str, l.full_text, Date.parse(l.created_at)], [ID, TEXT, TIME], name);
        assert.deepStrictEqual([l.favorite_count, l.retweet_count, l.reply_count], [4, 1, 2], name);
        assert.deepStrictEqual([l.in_reply_to_status_id_str, l.in_reply_to_screen_name], [PARENT, 'PawanKalyan'], name);
        assert.deepStrictEqual([t.quoted_status_result.result.legacy.full_text, l.quoted_status_id_str], ['quoted', QUOTED], name);
        const n = normalizeTweet(t);
        assert.strictEqual(n.author_handle, 'fan', name);
        assert.deepStrictEqual([n.media.length, n.media[0].video_url, n.media[0].preview_url], [1, HIGH, IMG], name);
        assert.strictEqual(t.core.user_results.result.legacy.followers_count, 30, name);
    }

    // No results is an ordinary answer.
    for (const empty of [{ data: { items: [], pagination: {} } }, { result: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [] }] } } }]) {
        assert(!adaptXPayload(empty, '/search').unreadable);
    }
    assert.strictEqual(written.length, 0);
    // Other endpoints are left as they are.
    const one = { tweet: { id_str: ID, full_text: TEXT, user: { screen_name: 'fan' } } };
    assert.deepStrictEqual(Object.keys(adaptXPayload(one, '/tweet')), ['tweet']);

    // Posts that cannot be read: reported with a sample, and not taken for "no mentions".
    blugateClient.withRateLimitRetry = (fn) => fn();
    let answer = { rows: [[ID, 'a'], [QUOTED, 'b']] };
    blugateClient.call = async () => ({ data: JSON.parse(JSON.stringify(answer)) });
    const { searchMentions, __private: { catchUpStart, upsertXGrievancesForSource } } = require('../src/services/grievanceService');
    const lost = await searchMentions('@PawanKalyan', 10);
    assert.deepStrictEqual([lost.length, lost.searchOk], [0, undefined]);
    assert(said.some((x) => /FORMAT NOT READABLE/.test(x)));
    assert(/x-unreadable-search\.json$/.test(written[0]));
    answer = layouts['renamed fields, author inside'];
    const found = await searchMentions('@PawanKalyan', 10);
    assert.deepStrictEqual([found.length, found.searchOk, found.nextCursor], [1, true, 'NEXT']);

    // Missed days: start from the last fetch that worked, at most a week back.
    assert.strictEqual(catchUpStart({ last_fetch_ok: '2026-12-28T03:00:00Z' }, '2026-12-28'), '2026-12-28');
    assert.strictEqual(catchUpStart({ last_fetch_ok: '2026-12-25T11:00:00Z' }, '2026-12-28'), '2026-12-25');
    assert.strictEqual(catchUpStart({ last_fetch_ok: '2026-11-01T11:00:00Z' }, '2026-12-28'), '2026-12-21');
    assert.strictEqual(catchUpStart({}, '2026-12-28'), '2026-12-21');

    // Catching up reads past pages that are stored already, and is only "ok" when every page was read.
    const Keyword = require('../src/models/Keyword');
    const none = { select: () => none, sort: () => none, lean: async () => [], then: (ok) => ok([]) };
    Keyword.find = () => none;
    const Model = { find: (q) => ({ select: () => ({ lean: async () => q.tweet_id.$in.map((id) => ({ tweet_id: id })) }) }), findOne: async () => ({ id: 'x' }) };
    const run = async (catchUp, failAt) => {
        let page = 0;
        const searchMentionsFn = async () => { page += 1; return Object.assign([{ tweet_id: String(page), text: 'x' }], { nextCursor: page < 6 ? `c${page}` : null, searchOk: page !== failAt }); };
        const r = await upsertXGrievancesForSource({ handle: '@PawanKalyan', id: 's' }, null, null, { searchMentionsFn, GrievanceModel: Model, catchUp });
        return [page, r.fetchOk];
    };
    assert.deepStrictEqual(await run(false), [1, true]);
    assert.deepStrictEqual(await run(true), [6, true]);
    assert.deepStrictEqual(await run(true, 3), [6, false]);

    loud();
    console.log('x any layout: all checks passed');
    process.exit(0);
})().catch((e) => { loud(); console.error(e); process.exit(1); });
