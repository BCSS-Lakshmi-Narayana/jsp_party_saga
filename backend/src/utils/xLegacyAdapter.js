/**
 * X (Twitter) response adapter: new layout → old (legacy) layout.
 *
 * From 3 Dec 2026 the X search endpoint served through BluGate returns posts in
 * a new layout. Every parser in this app reads the old one, so a search
 * silently came back empty (no mentions were saved). This rewrites a response
 * in place, as soon as it arrives, into the old layout:
 *
 *   instruction.__typename             → instruction.type
 *   entry.entry_id                     → entry.entryId
 *   entry.content.content              → entry.content.itemContent
 *   tweet.details.full_text / created_at_ms, tweet.counts.*,
 *   tweet.media_entities / mention_entities / url_entities,
 *   tweet.reply_to_results / reply_to_user_results,
 *   tweet.quoted_tweet_results, tweet.retweeted_status_results
 *                                      → tweet.legacy.{full_text, created_at, id_str,
 *                                        *_count, entities, extended_entities,
 *                                        in_reply_to_*, quoted_status_*, retweeted_status_result}
 *   user.core.{name, screen_name}, user.avatar, user.relationship_counts,
 *   user.verification, user.profile_bio
 *                                      → user.legacy.{name, screen_name,
 *                                        profile_image_url_https, followers_count, verified, description}
 *
 * Responses already in the old layout (e.g. user timelines) pass through unchanged:
 * a field is only filled when the old one is missing.
 */

const fs = require('fs');
const path = require('path');
const { findPosts, findNextCursor, countPostIds } = require('./xAnyLayout');

const fill = (obj, key, value) => {
    if (value === undefined || value === null) return;
    if (obj[key] === undefined || obj[key] === null || obj[key] === '') obj[key] = value;
};

/** New-layout media entity → old legacy media item (what normalizeMediaItem / extractMediaFromLegacy read). */
const toLegacyMedia = (m) => {
    if (!m || typeof m !== 'object') return null;
    if (m.media_url_https || m.type) return m; // already old layout
    const info = m.media_results?.result?.media_info || {};
    const kind = info.__typename;
    const type = kind === 'ApiVideo' ? 'video' : kind === 'ApiGif' ? 'animated_gif' : 'photo';
    const image = info.original_img_url || info.preview_image?.original_img_url;
    const out = {
        id_str: m.id_str || m.media_results?.result?.media_id,
        media_key: m.media_results?.result?.media_key || m.id_str,
        type,
        url: m.url,
        display_url: m.display_url,
        expanded_url: m.expanded_url,
        indices: m.indices,
        media_url_https: image,
    };
    if (type !== 'photo') {
        out.video_info = {
            duration_millis: info.duration_millis,
            aspect_ratio: info.aspect_ratio ? [info.aspect_ratio.numerator, info.aspect_ratio.denominator] : undefined,
            variants: (info.variants || []).map((v) => ({ bitrate: v.bit_rate, content_type: v.content_type, url: v.url })),
        };
    }
    return out;
};

const adaptUser = (u) => {
    if (!u || typeof u !== 'object' || !u.core || typeof u.core !== 'object') return;
    const legacy = (u.legacy && typeof u.legacy === 'object') ? u.legacy : (u.legacy = {});
    fill(legacy, 'screen_name', u.core.screen_name);
    fill(legacy, 'name', u.core.name);
    fill(legacy, 'profile_image_url_https', u.avatar?.image_url);
    fill(legacy, 'followers_count', u.relationship_counts?.followers);
    fill(legacy, 'friends_count', u.relationship_counts?.following);
    fill(legacy, 'description', u.profile_bio?.description);
    fill(legacy, 'location', u.location?.location);
    if (u.verification) {
        fill(legacy, 'verified', u.verification.verified);
        fill(u, 'is_blue_verified', u.verification.is_blue_verified);
    }
    if (u.core.created_at_ms) fill(legacy, 'created_at', new Date(u.core.created_at_ms).toUTCString());
};

const unwrapTweet = (r) => {
    let t = r;
    for (let i = 0; i < 4 && t && typeof t === 'object'; i++) {
        if (t.__typename === 'TweetWithVisibilityResults' && t.tweet) t = t.tweet;
        else if (t.result && !t.details && !t.legacy) t = t.result;
        else break;
    }
    return t;
};

const adaptTweet = (t) => {
    if (!t || typeof t !== 'object' || !t.details || typeof t.details !== 'object') return;
    const d = t.details;
    const legacy = (t.legacy && typeof t.legacy === 'object') ? t.legacy : (t.legacy = {});
    const id = t.rest_id || legacy.id_str;

    fill(legacy, 'id_str', id);
    fill(legacy, 'full_text', d.full_text);
    if (d.created_at_ms) fill(legacy, 'created_at', new Date(Number(d.created_at_ms)).toUTCString());
    fill(legacy, 'display_text_range', d.display_text_range);
    fill(legacy, 'conversation_id_str', t.conversation_id_str || d.conversation_id_str);

    const c = t.counts || {};
    for (const k of ['favorite_count', 'retweet_count', 'reply_count', 'quote_count', 'bookmark_count']) fill(legacy, k, c[k]);

    const userId = t.core?.user_results?.result?.rest_id;
    fill(legacy, 'user_id_str', userId);

    // Entities
    const media = (t.media_entities || []).map(toLegacyMedia).filter(Boolean);
    const entities = (legacy.entities && typeof legacy.entities === 'object') ? legacy.entities : (legacy.entities = {});
    fill(entities, 'user_mentions', (t.mention_entities || []).map((m) => ({ ...m, id_str: m.id_str })));
    fill(entities, 'urls', t.url_entities || []);
    fill(entities, 'hashtags', d.hashtag_entities || []);
    fill(entities, 'symbols', d.cashtag_entities || []);
    if (media.length) {
        fill(entities, 'media', media);
        if (!legacy.extended_entities) legacy.extended_entities = { media };
    }

    // Reply
    const replyId = t.reply_to_results?.rest_id || t.reply_to_results?.result?.rest_id;
    const replyUser = t.reply_to_user_results?.result;
    fill(legacy, 'in_reply_to_status_id_str', replyId);
    fill(legacy, 'in_reply_to_user_id_str', replyUser?.rest_id);
    fill(legacy, 'in_reply_to_screen_name', replyUser?.core?.screen_name || replyUser?.legacy?.screen_name);

    // Quote
    const quote = t.quoted_tweet_results || t.quotedPostResults;
    if (quote && (quote.result || quote.rest_id)) {
        fill(legacy, 'is_quote_status', true);
        fill(legacy, 'quoted_status_id_str', quote.rest_id || quote.result?.rest_id);
        if (quote.result && !t.quoted_status_result) t.quoted_status_result = { result: quote.result };
    }

    // Retweet
    const rt = t.retweeted_status_results || t.retweeted_status_result;
    if (rt && rt.result && !legacy.retweeted_status_result) legacy.retweeted_status_result = { result: rt.result };

    if (t.views && typeof t.views.count === 'number') t.views.count = String(t.views.count);
};

// ---------------------------------------------------------------------------
// Flat layout (seen 16 Dec 2026 on twitter241 /search, /search-v2, /search-v3):
//   { ok, count, next_cursor, previous_cursor, items: [{ id, url, text, lang, created_at (ISO),
//     conversation_id, reply_to {post_id, user_id, username}, is_quote, is_repost,
//     author {id, username, name, bio, location, avatar, banner, verified, protected,
//             followers, following, posts_count, joined_at},
//     stats {views, likes, reposts, replies, quotes, bookmarks},
//     media [{type, url, preview_url, width, height, duration_ms}],
//     tags {hashtags, cashtags, mentions, links}, quoted_post }] }
// The parsers read a timeline, so it is rebuilt as result.timeline.instructions.
// ---------------------------------------------------------------------------
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** ISO / epoch → X's legacy date string ("Wed Dec 16 12:17:15 +0000 2026"). */
const legacyDate = (v) => {
    const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v);
    if (Number.isNaN(d.getTime())) return undefined;
    const p = (n) => String(n).padStart(2, '0');
    return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000 ${d.getUTCFullYear()}`;
};

const isFlatPost = (x) => !!(x && typeof x === 'object' && x.id && typeof x.text === 'string' && x.author && x.author.username);

const flatUser = (a = {}) => ({
    __typename: 'User',
    rest_id: a.id ? String(a.id) : undefined,
    core: { screen_name: a.username, name: a.name || a.username },
    legacy: {
        id_str: a.id ? String(a.id) : undefined,
        screen_name: a.username,
        name: a.name || a.username,
        description: a.bio || '',
        location: a.location || '',
        profile_image_url_https: a.avatar,
        profile_banner_url: a.banner || undefined,
        followers_count: a.followers || 0,
        friends_count: a.following || 0,
        statuses_count: a.posts_count || 0,
        verified: !!a.verified,
        protected: !!a.protected,
        created_at: a.joined_at ? legacyDate(a.joined_at) : undefined,
    },
    is_blue_verified: !!a.verified,
});

const flatMedia = (m = {}, i = 0) => {
    const type = m.type === 'video' ? 'video' : (m.type === 'gif' || m.type === 'animated_gif') ? 'animated_gif' : 'photo';
    const out = {
        id_str: m.id ? String(m.id) : undefined,
        media_key: m.media_key || (m.id ? String(m.id) : `flat_${i}`),
        type,
        media_url_https: type === 'photo' ? (m.url || m.preview_url) : (m.preview_url || m.url),
        original_info: m.width && m.height ? { width: m.width, height: m.height } : undefined,
    };
    if (type !== 'photo') {
        out.video_info = {
            duration_millis: m.duration_ms,
            variants: m.variants || (m.url ? [{ content_type: 'video/mp4', bitrate: 0, url: m.url }] : []),
        };
    }
    return out;
};

const tagText = (t) => (typeof t === 'string' ? t.replace(/^[#$@]/, '') : (t && (t.text || t.tag || t.username || t.screen_name)) || '');

const flatTweet = (x, depth = 0) => {
    const s = x.stats || {};
    const tags = x.tags || {};
    const media = (Array.isArray(x.media) ? x.media : []).map(flatMedia);
    const legacy = {
        id_str: String(x.id),
        full_text: x.text,
        created_at: legacyDate(x.created_at || x.timestamp),
        lang: x.lang,
        conversation_id_str: x.conversation_id ? String(x.conversation_id) : String(x.id),
        favorite_count: s.likes || 0,
        retweet_count: s.reposts || 0,
        reply_count: s.replies || 0,
        quote_count: s.quotes || 0,
        bookmark_count: s.bookmarks || 0,
        in_reply_to_status_id_str: x.reply_to?.post_id ? String(x.reply_to.post_id) : undefined,
        in_reply_to_user_id_str: x.reply_to?.user_id ? String(x.reply_to.user_id) : undefined,
        in_reply_to_screen_name: x.reply_to?.username || undefined,
        is_quote_status: !!(x.is_quote || x.quoted_post),
        entities: {
            hashtags: (tags.hashtags || []).map((h) => ({ text: tagText(h) })),
            symbols: (tags.cashtags || []).map((h) => ({ text: tagText(h) })),
            user_mentions: (tags.mentions || []).map((h) => ({ screen_name: tagText(h) })),
            urls: (tags.links || []).map((l) => (typeof l === 'string' ? { expanded_url: l, url: l } : { expanded_url: l.expanded_url || l.url, url: l.url })),
            media,
        },
        extended_entities: media.length ? { media } : undefined,
    };
    const tweet = {
        __typename: 'Tweet',
        rest_id: String(x.id),
        core: { user_results: { result: flatUser(x.author) } },
        views: { count: String(s.views || 0) },
        legacy,
    };
    if (x.quoted_post && isFlatPost(x.quoted_post) && depth < 2) {
        const q = flatTweet(x.quoted_post, depth + 1);
        legacy.quoted_status_id_str = q.rest_id;
        tweet.quoted_status_result = { result: q };
    }
    const rp = x.reposted_post || x.retweeted_post || x.repost_of;
    if (rp && isFlatPost(rp) && depth < 2) legacy.retweeted_status_result = { result: flatTweet(rp, depth + 1) };
    return tweet;
};

/** Flat { items: [...] } response → adds result.timeline.instructions (items are kept). */
const adaptFlatPayload = (data) => {
    if (!Array.isArray(data.items) || !data.items.some(isFlatPost) || data.result?.timeline) return;
    const entries = data.items.filter(isFlatPost).map((x) => ({
        entryId: `tweet-${x.id}`,
        sortIndex: String(x.id),
        content: {
            entryType: 'TimelineTimelineItem',
            __typename: 'TimelineTimelineItem',
            itemContent: { itemType: 'TimelineTweet', __typename: 'TimelineTweet', tweet_results: { result: flatTweet(x) } },
        },
    }));
    if (data.previous_cursor) entries.unshift({ entryId: 'cursor-top-0', content: { entryType: 'TimelineTimelineCursor', cursorType: 'Top', value: data.previous_cursor } });
    if (data.next_cursor) entries.push({ entryId: 'cursor-bottom-0', content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom', value: data.next_cursor } });
    data.result = { ...(data.result || {}), timeline: { instructions: [{ type: 'TimelineAddEntries', entries }] } };
};

// The places the parsers look for a timeline.
const knownInstructions = (data) => data.result?.timeline?.instructions || data.timeline?.instructions
    || data.data?.search_by_raw_query?.search_timeline?.timeline?.instructions || data.data?.user?.result?.timeline_response?.timeline?.instructions;
const hasReadableTweet = (node, level = 0) => !!node && typeof node === 'object' && level < 16
    && ((typeof node.legacy?.full_text === 'string' && !!node.legacy.id_str) || Object.values(node).some((v) => hasReadableTweet(v, level + 1)));

const SAMPLE_DIR = path.resolve(__dirname, '../../logs');
/** Loud, and with the answer kept, so a layout nobody can read is noticed and fixed the same day. */
const reportUnreadable = (data, endpoint) => {
    const file = path.join(SAMPLE_DIR, `x-unreadable-${endpoint}.json`);
    try { fs.mkdirSync(SAMPLE_DIR, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } catch (_) { /* the message below is enough */ }
    console.error(`[X] FORMAT NOT READABLE: /${endpoint} answered, but no post could be read from it. Nothing is lost: missed days are fetched again once it can be read. Sample: ${file}`);
};

/**
 * Last step for searches and account timelines: when no post can be read the usual way, read the
 * answer without assuming a layout (utils/xAnyLayout.js) and rebuild the timeline the parsers expect.
 * When even that fails although the answer holds posts, `data.unreadable` is set.
 */
const readAnyLayout = (data, endpoint) => {
    if (hasReadableTweet(knownInstructions(data) || (/^search/.test(endpoint) ? null : data))) return;
    const items = findPosts(data);
    if (items.length) {
        data.result = undefined;
        data.items = items;
        data.next_cursor = findNextCursor(data);
        adaptFlatPayload(data);
        return;
    }
    const isEmptyAnswer = Array.isArray(knownInstructions(data)) || Array.isArray(data.items) || Array.isArray(data.data?.items);
    if (countPostIds(data) >= 2 || (/^search/.test(endpoint) && !isEmptyAnswer)) {
        reportUnreadable(data, endpoint);
        data.unreadable = true;
    }
};

/**
 * Rewrite a whole X response (any endpoint) in place. Returns the same object.
 * Safe to call on old-layout data and on non-X data (it only touches the shapes above).
 * `endpoint` ('search', 'user-tweets', ...) lets searches and timelines be read in any layout.
 */
const adaptXPayload = (data, endpoint = '') => {
    if (!data || typeof data !== 'object') return data;
    adaptFlatPayload(data);
    const seen = new WeakSet();
    const stack = [data];
    while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object' || seen.has(node)) continue;
        seen.add(node);

        if (Array.isArray(node)) {
            for (const x of node) if (x && typeof x === 'object') stack.push(x);
            continue;
        }

        // Timeline instruction: only __typename is sent now; the parsers look for `type`
        if (/^Timeline/.test(node.__typename || '') && (Array.isArray(node.entries) || node.entry)) fill(node, 'type', node.__typename);

        // Timeline entry: entry_id → entryId; content.content → content.itemContent
        if (node.entry_id !== undefined && node.entryId === undefined) node.entryId = node.entry_id;
        if (node.sort_index !== undefined && node.sortIndex === undefined) node.sortIndex = node.sort_index;
        if (node.__typename === 'TimelineTimelineItem' && node.content && !node.itemContent) node.itemContent = node.content;
        if (node.__typename === 'TimelineTimelineCursor') {
            fill(node, 'cursorType', node.cursor_type);
        }

        if (node.__typename === 'Tweet' || (node.details && node.rest_id && node.counts)) adaptTweet(node);
        if (node.__typename === 'User') adaptUser(node);

        for (const v of Object.values(node)) if (v && typeof v === 'object') stack.push(v);
    }
    const name = String(endpoint).replace(/^\/+/, '').split('?')[0];
    if (/^(search|user-tweets)/.test(name) && !Array.isArray(data)) readAnyLayout(data, name);
    return data;
};

module.exports = { adaptXPayload, toLegacyMedia, unwrapTweet };
