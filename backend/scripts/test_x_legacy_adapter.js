// Checks the X new-layout → legacy-layout adapter on a synthetic post (no scraped data).
const assert = require('assert');
const { adaptXPayload } = require('../src/utils/xLegacyAdapter');

const newLayout = { result: { timeline: { instructions: [{ __typename: 'TimelineAddEntries', entries: [
  { entry_id: 'tweet-1', sort_index: '1', content: { __typename: 'TimelineTimelineItem', content: { __typename: 'TimelineTweet', tweet_results: { rest_id: '1', result: {
    __typename: 'Tweet', rest_id: '1',
    core: { user_results: { result: { __typename: 'User', rest_id: '9', core: { name: 'Test User', screen_name: 'tester' }, avatar: { image_url: 'https://pbs.twimg.com/a.jpg' }, relationship_counts: { followers: 42 }, verification: { verified: false, is_blue_verified: true }, legacy: {} } } },
    counts: { favorite_count: 3, retweet_count: 1, reply_count: 0, quote_count: 0, bookmark_count: 0 },
    details: { full_text: '@PawanKalyan hello', created_at_ms: 1796388488000, hashtag_entities: [], cashtag_entities: [] },
    legacy: { lang: 'en' },
    mention_entities: [{ id_str: '5', screen_name: 'PawanKalyan', indices: [0, 12] }],
    url_entities: [],
    media_entities: [
      { id_str: 'm1', url: 'https://t.co/x', media_results: { result: { media_id: 'm1', media_info: { __typename: 'ApiImage', original_img_url: 'https://pbs.twimg.com/media/p.jpg' } } } },
      { id_str: 'm2', url: 'https://t.co/y', media_results: { result: { media_id: 'm2', media_info: { __typename: 'ApiVideo', duration_millis: 1000, preview_image: { original_img_url: 'https://pbs.twimg.com/t.jpg' }, variants: [{ bit_rate: 832000, content_type: 'video/mp4', url: 'https://video.twimg.com/v.mp4' }] } } } },
    ],
    reply_to_results: { rest_id: '0' },
    reply_to_user_results: { result: { __typename: 'User', rest_id: '5', core: { screen_name: 'PawanKalyan' } } },
    views: { count: '7' },
  } } } } },
  { entry_id: 'cursor-bottom-1', content: { __typename: 'TimelineTimelineCursor', cursor_type: 'Bottom', value: 'abc' } },
] }] } } };

adaptXPayload(newLayout);
const entry = newLayout.result.timeline.instructions[0].entries[0];
assert.strictEqual(entry.entryId, 'tweet-1');
const t = entry.content.itemContent.tweet_results.result;
assert.strictEqual(t.legacy.full_text, '@PawanKalyan hello');
assert.strictEqual(t.legacy.id_str, '1');
assert.strictEqual(new Date(t.legacy.created_at).getTime(), 1796388488000);
assert.strictEqual(t.legacy.favorite_count, 3);
assert.strictEqual(t.legacy.entities.user_mentions[0].screen_name, 'PawanKalyan');
assert.strictEqual(t.legacy.in_reply_to_status_id_str, '0');
assert.strictEqual(t.legacy.in_reply_to_screen_name, 'PawanKalyan');
assert.deepStrictEqual(t.legacy.extended_entities.media.map((m) => m.type), ['photo', 'video']);
assert.strictEqual(t.legacy.extended_entities.media[1].video_info.variants[0].bitrate, 832000);
const u = t.core.user_results.result;
assert.strictEqual(u.legacy.screen_name, 'tester');
assert.strictEqual(u.legacy.followers_count, 42);
assert.strictEqual(newLayout.result.timeline.instructions[0].entries[1].content.cursorType, 'Bottom');

// The shared normaliser reads the adapted post.
const n = require('../src/services/rapidApiXService').normalizeTweet(t);
assert.strictEqual(n.text || n.full_text, '@PawanKalyan hello');
assert.strictEqual(n.media.length, 2);

// Old layout passes through unchanged.
const old = { __typename: 'Tweet', rest_id: '2', legacy: { id_str: '2', full_text: 'old text', created_at: 'Wed Dec 03 10:00:00 +0000 2026' } };
const before = JSON.stringify(old);
adaptXPayload({ result: old });
assert.strictEqual(JSON.stringify(old), before);

// Flat layout (16 Dec 2026): { ok, count, next_cursor, items: [...] } → result.timeline entries.
const flat = {
    ok: true, count: 1, next_cursor: 'CUR2', previous_cursor: null,
    items: [{
        id: '2133174614721487072', url: 'https://x.com/fan/status/2133174614721487072', text: '@JanaSenaParty జనసేన #JSP', lang: 'te',
        created_at: '2026-12-16T12:17:15.274Z', conversation_id: '2133174614721487072',
        reply_to: { post_id: '99', user_id: null, username: 'JanaSenaParty' }, is_quote: false, is_repost: false,
        author: { id: '7', username: 'fan', name: 'Fan', bio: 'bio', avatar: 'https://pbs.twimg.com/a.jpg', verified: false, followers: 3, following: 28, posts_count: 21, joined_at: '2023-04-02T13:38:33.000Z' },
        stats: { views: 2, likes: 5, reposts: 1, replies: 0, quotes: 0, bookmarks: 0 },
        media: [{ type: 'video', url: 'https://video.twimg.com/v.mp4', preview_url: 'https://pbs.twimg.com/v.jpg', width: 640, height: 360, duration_ms: 1000 }],
        tags: { hashtags: ['JSP'], cashtags: [], mentions: ['JanaSenaParty'], links: [] },
        quoted_post: null,
    }],
};
adaptXPayload(flat);
const fe = flat.result.timeline.instructions[0].entries;
assert.strictEqual(fe[0].entryId, 'tweet-2133174614721487072');
assert.strictEqual(fe[1].content.cursorType, 'Bottom');
assert.strictEqual(fe[1].content.value, 'CUR2');
const ft = fe[0].content.itemContent.tweet_results.result;
assert.strictEqual(new Date(ft.legacy.created_at).getTime(), Date.parse('2026-12-16T12:17:15Z'));
assert.strictEqual(ft.legacy.favorite_count, 5);
assert.strictEqual(ft.legacy.in_reply_to_status_id_str, '99');
assert.strictEqual(ft.legacy.entities.hashtags[0].text, 'JSP');
assert.strictEqual(ft.core.user_results.result.legacy.screen_name, 'fan');
const fn = require('../src/services/rapidApiXService').normalizeTweet(ft);
assert.strictEqual(fn.author_handle, 'fan');
assert.strictEqual(fn.media.length, 1);
assert.strictEqual(flat.items.length, 1); // raw items are kept

// "social_post" layout (28 Dec 2026): { data: { items: [...], pagination } } → result.timeline entries.
const socialPost = (over) => ({
    entity_type: 'social_post', id: '2137407764767051854', text: '@PawanKalyan జనసేన #JanaSena', username: 'fan', created_at: '2026-12-28T04:38:16.000Z',
    metrics: { likes: 4, comments: 2, shares: 1, views: null, quotes: 0, bookmarks: 0 }, media: [], links: [],
    user_mentions: [{ id: '1848033674', username: 'PawanKalyan', name: 'Pawan Kalyan' }],
    attributes: { tags: ['JanaSena'], language: 'te', author_id: '7' },
    author_name: 'Fan', author_verified: false, author_metrics: { followers: 30, following: 5, tweets: 9 }, author_avatar_url: 'https://pbs.twimg.com/a.jpg',
    conversation_id: '2137227377017278634', in_reply_to_status_id: '2137227377017278634', in_reply_to_user_id: '1848033674', quoted_post: null, reposted_post: null, ...over,
});
const social = {
    data: {
        items: [socialPost({
            media: [{ type: 'video', url: 'https://pbs.twimg.com/v.jpg', thumbnail_url: 'https://pbs.twimg.com/v.jpg', video_info: { duration_millis: 1000, variants: [{ url: 'https://video.twimg.com/v.mp4', content_type: 'video/mp4', bitrate: 832000 }] } }],
            quoted_post: socialPost({ id: '2137398352669278236', text: 'quoted', username: 'other' }),
        })],
        pagination: { prev_cursor: null, next_cursor: 'CUR3', has_more: true },
    },
};
adaptXPayload(social, '/search');
const se = social.result.timeline.instructions[0].entries;
assert.strictEqual(se.length, 2);
assert.strictEqual(se[1].content.value, 'CUR3');
const st = se[0].content.itemContent.tweet_results.result;
assert.strictEqual(st.legacy.full_text, '@PawanKalyan జనసేన #JanaSena');
assert.strictEqual(new Date(st.legacy.created_at).getTime(), Date.parse('2026-12-28T04:38:16Z'));
assert.deepStrictEqual([st.legacy.favorite_count, st.legacy.retweet_count, st.legacy.reply_count], [4, 1, 2]);
assert.strictEqual(st.legacy.entities.user_mentions[0].screen_name, 'PawanKalyan');
assert.strictEqual(st.legacy.in_reply_to_status_id_str, '2137227377017278634');
assert.strictEqual(st.legacy.in_reply_to_screen_name, 'PawanKalyan');
assert.strictEqual(st.quoted_status_result.result.legacy.full_text, 'quoted');
const sn = require('../src/services/rapidApiXService').normalizeTweet(st);
assert.strictEqual(sn.author_handle, 'fan');
assert.strictEqual(sn.media[0].video_url, 'https://video.twimg.com/v.mp4');
assert.strictEqual(sn.media[0].preview_url, 'https://pbs.twimg.com/v.jpg');

console.log('x legacy adapter: all checks passed');
