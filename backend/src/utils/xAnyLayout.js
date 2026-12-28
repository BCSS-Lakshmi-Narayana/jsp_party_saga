/**
 * Reads posts out of an X search/timeline response whatever its layout.
 *
 * The provider renames and moves fields without notice (3, 16 and 28 Dec 2026), and every time
 * the app quietly saved nothing. This does not follow a layout. It relies on what cannot
 * change: a post has a numeric X id (which also holds its time), a text, and an author, and its
 * files live on twimg.com. Field names are matched loosely (favorite_count, likes, likeCount).
 *
 * Output: the "flat" posts that xLegacyAdapter turns into the layout the parsers read.
 */
const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const isObj = (v) => !!v && typeof v === 'object';

/** Time inside an X id; null when the value is not a post id. */
const idTime = (id) => {
    if (!/^\d{15,20}$/.test(String(id))) return null;
    const ms = Number((BigInt(id) >> 22n) + 1288834974657n);
    return ms > Date.UTC(2010, 10, 4) && ms < Date.now() + 86400000 ? ms : null;
};

const OTHER_THINGS = /quot|repost|retweet|reply|parent|media|entit|mention|link|url|author|user|core|account|owner|card|poll|article|birdwatch|community|pinned/;
const ID = ['idstr', 'restid', 'tweetid', 'postid', 'statusid', 'id'];
const TEXT = ['fulltext', 'text', 'tweettext', 'posttext', 'content', 'body', 'message', 'caption', 'title'];
const USERNAME = ['screenname', 'username', 'handle'];

/** Values of an object and the objects inside it, nearest first, by field name and by parent+field name. */
const fieldsOf = (node, skip = null, depth = 3) => {
    const out = new Map();
    const put = (k, v) => { if (v !== null && v !== undefined && v !== '' && !out.has(k)) out.set(k, v); };
    let level = [[node, '']];
    for (let d = 0; d <= depth && level.length; d += 1) {
        const next = [];
        for (const [o, parent] of level) {
            for (const [key, v] of Object.entries(o)) {
                const k = norm(key);
                if (!isObj(v)) { put(k, v); if (parent) put(parent + k, v); } else if (!Array.isArray(v) && !(skip && skip.test(k))) next.push([v, k]);
            }
        }
        level = next;
    }
    return out;
};
const pick = (map, names) => { for (const n of names) if (map.has(n)) return map.get(n); return undefined; };
const count = (map, names) => Number(pick(map, names)) || 0;
/** Objects / arrays directly under a post (or one wrapper down) whose field name matches. */
const parts = (node, rx, depth = 2) => Object.entries(node).flatMap(([k, v]) => {
    if (!isObj(v)) return [];
    if (rx.test(norm(k))) return [v];
    return depth && !Array.isArray(v) && !(OTHER_THINGS.test(norm(k)) && !/entit/.test(norm(k))) ? parts(v, rx, depth - 1) : [];
});

const readMedia = (node) => {
    const items = parts(node, /media|photo|video|image|attachment/).flatMap((v) => (Array.isArray(v) ? v : [v]));
    const seen = new Set();
    return items.flatMap((m) => {
        const raw = JSON.stringify(m).replace(/\\\//g, '/');
        const files = [...new Set(raw.match(/https:\/\/video\.twimg\.com\/[^"\\]+?\.mp4[^"\\]*/g) || [])];
        const image = (raw.match(/https:\/\/pbs\.twimg\.com\/(?!profile_)[^"\\]+/) || [])[0];
        const main = files[0] || image;
        if (!main || seen.has(main)) return [];
        seen.add(main);
        const size = (u) => { const s = u.match(/\/(\d+)x(\d+)\//); return s ? s[1] * s[2] : 0; };
        return [{
            type: files.length ? (/animated_?gif|"gif"/i.test(raw) ? 'gif' : 'video') : 'photo',
            url: main,
            preview_url: image,
            variants: files.length ? files.map((url) => ({ url, content_type: 'video/mp4', bitrate: size(url) })) : undefined,
        }];
    });
};

/** One object → flat post, or null when it is not a post. */
const readPost = (node, depth = 0) => {
    if (!isObj(node) || Array.isArray(node)) return null;
    const own = new Map(Object.entries(node).filter(([, v]) => !isObj(v)).map(([k, v]) => [norm(k), v]));
    // The post's own link carries both its id and its author.
    const link = [...own.values()].map((v) => String(v).match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d+)/)).find(Boolean);
    const id = (link && link[2]) || ID.map((k) => own.get(k)).filter((v) => typeof v === 'string').find(idTime);
    if (!id || !idTime(id)) return null;

    const f = fieldsOf(node, OTHER_THINGS);
    const text = TEXT.map((k) => f.get(k)).find((v) => typeof v === 'string');
    if (text === undefined) return null;

    const who = new Map();
    for (const a of parts(node, /^(author|user(?!mention)|core|account|owner)/)) for (const [k, v] of fieldsOf(a, /entit|pinned|status/, 4)) if (!who.has(k)) who.set(k, v);
    const username = (link && link[1]) || pick(who, USERNAME) || pick(f, USERNAME) || pick(f, ['authorusername', 'authorhandle', 'userscreenname']);
    if (!username) return null;

    const mentions = parts(node, /mention/).flatMap((v) => (Array.isArray(v) ? v : [])).map((m) => (isObj(m) ? fieldsOf(m) : new Map([['username', m]])));
    const mentionId = (m) => pick(m, ['idstr', 'restid', 'userid', 'id']);
    const replyPart = parts(node, /reply(ing)?to|replied/).map((v) => fieldsOf(v))[0] || new Map();
    const replyId = [pick(f, ['inreplytostatusidstr', 'inreplytostatusid', 'inreplytotweetid', 'inreplytoid', 'replytopostid', 'replytoid']), ...ID.map((k) => replyPart.get(k))].find((v) => idTime(v));
    const replyUser = pick(f, ['inreplytouseridstr', 'inreplytouserid', 'replytouserid']) || replyPart.get('userid');
    const nested = (rx) => (depth > 1 ? undefined : parts(node, rx).map((v) => findPosts(v, depth + 1)[0]).find(Boolean)) || undefined;

    return {
        id,
        text,
        lang: pick(f, ['lang', 'language']),
        created_at: new Date(idTime(id)).toISOString(),
        conversation_id: pick(f, ['conversationidstr', 'conversationid']),
        reply_to: replyId ? {
            post_id: replyId,
            user_id: replyUser,
            username: pick(f, ['inreplytoscreenname', 'inreplytousername']) || pick(replyPart, USERNAME)
                || pick(mentions.find((m) => replyUser && String(mentionId(m)) === String(replyUser)) || new Map(), USERNAME),
        } : undefined,
        author: {
            id: pick(f, ['authorid', 'userid', 'useridstr']) || pick(who, ['restid', 'idstr', 'userid', 'id']),
            username,
            name: pick(f, ['authorname', 'authordisplayname']) || pick(who, ['displayname', 'name']),
            bio: pick(f, ['authorbio']) || pick(who, ['description', 'bio']),
            location: pick(f, ['authorlocation']) || (typeof who.get('location') === 'string' ? who.get('location') : undefined),
            avatar: [...f.values(), ...who.values()].find((v) => /^https:\/\/(pbs|abs)\.twimg\.com\/.*profile_images\//.test(v)),
            verified: [pick(f, ['authorverified']), who.get('verified'), who.get('isblueverified'), who.get('blueverified')].includes(true),
            followers: count(who, ['followerscount', 'followercount', 'followers']),
            following: count(who, ['friendscount', 'followingcount', 'following']),
        },
        stats: {
            views: count(f, ['views', 'viewcount', 'viewscount', 'impressions', 'impressioncount']),
            likes: count(f, ['favoritecount', 'likes', 'likecount', 'likescount', 'favorites']),
            reposts: count(f, ['retweetcount', 'reposts', 'repostcount', 'retweets', 'shares', 'sharecount']),
            replies: count(f, ['replycount', 'replies', 'repliescount', 'comments', 'commentcount']),
            quotes: count(f, ['quotecount', 'quotes']),
            bookmarks: count(f, ['bookmarkcount', 'bookmarks']),
        },
        media: readMedia(node),
        tags: {
            hashtags: (text.match(/#[\p{L}\p{M}\p{N}_]+/gu) || []).map((t) => t.slice(1)),
            mentions: [...new Set([...mentions.map((m) => pick(m, USERNAME)).filter(Boolean), ...(text.match(/@\w{1,15}/g) || []).map((t) => t.slice(1))])],
            links: parts(node, /^(links?|urls?|urlentities)$/).flatMap((v) => (Array.isArray(v) ? v : [])).filter((l) => isObj(l) && (l.expanded_url || l.url)),
        },
        quoted_post: nested(/quot/),
        reposted_post: nested(/repost|retweet/),
    };
};

/** Every post in a response, in order. Posts inside a post (quoted, reposted) stay inside it. */
function findPosts(data, depth = 0) {
    const out = new Map();
    const walk = (node, level) => {
        if (!isObj(node) || level > 14) return;
        const post = readPost(node, depth);
        if (post) { if (!out.has(post.id)) out.set(post.id, post); return; }
        for (const v of Object.values(node)) walk(v, level + 1);
    };
    walk(data, 0);
    return [...out.values()];
}

/** The cursor of the next page, wherever it is. */
const findNextCursor = (node, parent = '', level = 0) => {
    if (!isObj(node) || level > 14) return null;
    if (/^bottom$/i.test(node.cursorType || node.cursor_type || '') && typeof node.value === 'string') return node.value;
    for (const [key, v] of Object.entries(node)) {
        const k = norm(key);
        if (typeof v === 'string' && v && (/^next(page)?(cursor|token)$/.test(k) || (/cursor/.test(parent) && /^(bottom|next)$/.test(k)))) return v;
    }
    for (const [key, v] of Object.entries(node)) { const c = findNextCursor(v, norm(key), level + 1); if (c) return c; }
    return null;
};

/** How many different post ids a response holds, read or not: ids with no readable post mean a layout we cannot read. */
const countPostIds = (data) => new Set((JSON.stringify(data) || '').match(/(?<=["/:-])\d{18,20}(?=["/?-])/g)?.filter(idTime) || []).size;

module.exports = { findPosts, findNextCursor, countPostIds, idTime };
