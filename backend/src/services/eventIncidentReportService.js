/**
 * eventIncidentReportService — the numbers and evidence behind an incident
 * event's dashboard panel and report (GET /api/events/:id/incident).
 *
 * Built from EventItemAnalysis (one verdict per post and comment, see
 * eventIncidentAnalysisService) joined to the posts and comments themselves.
 * Only items the model judged to be about the subject are counted; every
 * figure that names a post or comment links to it.
 *
 * Everything is read inside the event's data vertical, which for an incident
 * event is 'ext' — outside the logged-in user's own vertical by design.
 */
const Content = require('../models/Content');
const Comment = require('../models/Comment');
const EventItemAnalysis = require('../models/EventItemAnalysis');
const { inEventData } = require('./eventIncidentAnalysisService');

const IST = '+05:30';
const dayIST = (d) => new Date(new Date(d).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const engagementOf = (e = {}) => (e.likes || 0) + (e.retweets || 0) + (e.comments || 0) + Math.round((e.views || 0) / 100);
const bump = (o, k, by = 1) => { o[k] = (o[k] || 0) + by; };
const blank = () => ({ total: 0, negative: 0, neutral: 0, supportive: 0 });
const HASHTAG_RE = /#[\p{L}\p{M}\p{N}_]+/gu;
const clip = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

const incidentSummary = (event, { from = null, to = null } = {}) => inEventData(event, async () => {
    // Nothing posted before the event started counts (searches also return
    // old posts, e.g. the foundation's own PR from months earlier).
    const start = event.start_date ? new Date(event.start_date) : null;
    const asked = from ? new Date(`${from}T00:00:00${IST}`) : null;
    const window = {
        from: asked && (!start || asked > start) ? asked : start,
        to: to ? new Date(`${to}T23:59:59.999${IST}`) : null,
    };
    const inWindow = (d) => {
        if (!d) return !window.from && !window.to;
        const t = new Date(d);
        return (!window.from || t >= window.from) && (!window.to || t <= window.to);
    };

    const posts = await Content.find({ event_ids: event.id })
        .select('id content_id platform author author_handle content_url text published_at engagement').lean();
    const postById = new Map(posts.map((p) => [p.id, p]));
    // A reply that was also collected as a post (keyword search finds replies too) counts once, as the post.
    const postTweetIds = new Set(posts.filter((p) => p.platform === 'x').map((p) => p.content_id));
    const comments = (await Comment.find({ content_id: { $in: posts.map((p) => p.id) } })
        .select('comment_id content_id author_display_name text like_count published_at').lean())
        .filter((c) => !postTweetIds.has(c.comment_id));
    const commentById = new Map(comments.map((c) => [c.comment_id, c]));
    const analyses = (await EventItemAnalysis.find({ event_id: event.id }).lean())
        .filter((a) => !(a.item_type === 'comment' && postTweetIds.has(a.item_id)));

    const postsIn = posts.filter((p) => inWindow(p.published_at));
    const commentsIn = comments.filter((c) => inWindow(c.published_at));
    const rows = analyses.filter((a) => inWindow(a.published_at));
    const about = rows.filter((a) => a.about);

    const overall = { posts: blank(), comments: blank() };
    const byPlatform = {}; const byCategory = {}; const bySeverity = { high: 0, medium: 0, low: 0 };
    const byDay = {}; const tags = {};
    for (const a of about) {
        const side = a.item_type === 'post' ? overall.posts : overall.comments;
        side.total += 1; side[a.sentiment] += 1;
        const p = a.platform || 'unknown';
        byPlatform[p] = byPlatform[p] || blank();
        byPlatform[p].total += 1; byPlatform[p][a.sentiment] += 1;
        const d = a.published_at ? dayIST(a.published_at) : 'unknown';
        byDay[d] = byDay[d] || blank();
        byDay[d].total += 1; byDay[d][a.sentiment] += 1;
        if (a.sentiment === 'negative') {
            bump(byCategory, a.category || 'other');
            bump(bySeverity, a.severity || 'low');
            const text = a.item_type === 'post' ? postById.get(a.item_id)?.text : commentById.get(a.item_id)?.text;
            (String(text || '').match(HASHTAG_RE) || []).forEach((h) => bump(tags, h.toLowerCase()));
        }
    }

    const asPost = (a) => {
        const p = postById.get(a.item_id) || {};
        return {
            platform: a.platform, author: p.author || null, handle: p.author_handle || null, url: p.content_url || null,
            text: clip(p.text, 400), published_at: a.published_at, engagement: p.engagement || {},
            score: engagementOf(p.engagement), category: a.category, severity: a.severity,
            summary: a.summary, evidence: a.evidence, language: a.language,
        };
    };
    const asComment = (a) => {
        const c = commentById.get(a.item_id) || {};
        const parent = postById.get(a.content_id) || {};
        return {
            platform: a.platform, author: c.author_display_name || null, text: clip(c.text, 300),
            likes: c.like_count || 0, published_at: a.published_at, post_url: parent.content_url || null,
            post_author: parent.author || null, category: a.category, severity: a.severity,
            summary: a.summary, evidence: a.evidence,
        };
    };
    const neg = about.filter((a) => a.sentiment === 'negative');
    const sup = about.filter((a) => a.sentiment === 'supportive');
    const topPosts = (list) => list.filter((a) => a.item_type === 'post').map(asPost).sort((x, y) => y.score - x.score);
    const topComments = (list) => list.filter((a) => a.item_type === 'comment').map(asComment).sort((x, y) => y.likes - x.likes);

    // Who is spreading the negative posts.
    const amp = {};
    for (const a of neg.filter((x) => x.item_type === 'post')) {
        const p = postById.get(a.item_id) || {};
        const k = `${a.platform}:${p.author_handle || p.author || 'unknown'}`;
        amp[k] = amp[k] || { platform: a.platform, author: p.author || p.author_handle || 'Unknown', handle: p.author_handle || null, posts: 0, engagement: 0, views: 0 };
        amp[k].posts += 1;
        amp[k].engagement += engagementOf(p.engagement);
        amp[k].views += (p.engagement?.views || 0);
    }

    const analysedIds = new Set(rows.map((a) => a.item_id));
    return {
        event: {
            id: event.id, name: event.name, subject: event.analysis?.subject || event.name,
            start_date: event.start_date, end_date: event.end_date, status: event.status,
            platforms: event.platforms, keywords: (event.keywords || []).map((k) => k.keyword), last_polled_at: event.last_polled_at,
        },
        window: { from, to },
        generated_at: new Date().toISOString(),
        collected: {
            posts: postsIn.length,
            comments: commentsIn.length,
            analysed: rows.length,
            pending: postsIn.filter((p) => !analysedIds.has(p.id)).length + commentsIn.filter((c) => !analysedIds.has(c.comment_id)).length,
            not_about_subject: rows.length - about.length,
        },
        sentiment: overall,
        negative_share: (overall.posts.total + overall.comments.total)
            ? Math.round(((overall.posts.negative + overall.comments.negative) / (overall.posts.total + overall.comments.total)) * 100) : null,
        by_platform: Object.entries(byPlatform).map(([platform, v]) => ({ platform, ...v })).sort((a, b) => b.total - a.total),
        by_category: Object.entries(byCategory).map(([category, n]) => ({ category, n })).sort((a, b) => b.n - a.n),
        by_severity: bySeverity,
        by_day: Object.entries(byDay).filter(([d]) => d !== 'unknown').map(([day, v]) => ({ day, ...v })).sort((a, b) => a.day.localeCompare(b.day)),
        top_negative_posts: topPosts(neg).slice(0, 25),
        top_negative_comments: topComments(neg).slice(0, 25),
        top_supportive: [...topPosts(sup).slice(0, 5), ...topComments(sup).slice(0, 5)],
        amplifiers: Object.values(amp).sort((a, b) => b.posts - a.posts || b.engagement - a.engagement).slice(0, 15),
        hashtags: Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([tag, n]) => ({ tag, n })),
    };
});

/**
 * The event dashboard's feed for an incident event: each post (plain objects)
 * with its own verdict (`incident`) and what its replies / comments say
 * (`incident_replies`: counts, and the negative ones, most-liked first).
 */
const pickVerdict = (a) => (a ? {
    about: a.about, sentiment: a.about ? a.sentiment : 'neutral', category: a.category, severity: a.severity,
    evidence: a.evidence, summary: a.summary, language: a.language, analyzed_at: a.analyzed_at,
} : null);

const incidentFeed = (event, posts) => inEventData(event, async () => {
    const ids = posts.map((p) => p.id);
    const postTweetIds = new Set(posts.filter((p) => p.platform === 'x').map((p) => p.content_id));
    const [allComments, analyses] = await Promise.all([
        Comment.find({ content_id: { $in: ids } }).select('comment_id content_id author_display_name text like_count published_at').lean(),
        EventItemAnalysis.find({ event_id: event.id }).lean(),
    ]);
    const comments = allComments.filter((c) => !postTweetIds.has(c.comment_id));   // counted as posts
    const byItem = new Map(analyses.map((a) => [`${a.item_type}:${a.item_id}`, a]));
    const perPost = {};
    for (const c of comments) {
        const slot = perPost[c.content_id] || (perPost[c.content_id] = { total: 0, negative: 0, supportive: 0, neutral: 0, pending: 0, negative_items: [] });
        slot.total += 1;
        const v = pickVerdict(byItem.get(`comment:${c.comment_id}`));
        if (!v) { slot.pending += 1; continue; }
        slot[v.sentiment] += 1;
        if (v.sentiment === 'negative') {
            slot.negative_items.push({
                author: c.author_display_name || 'Unknown', text: clip(c.text, 400), likes: c.like_count || 0,
                published_at: c.published_at, category: v.category, severity: v.severity, evidence: v.evidence, summary: v.summary,
            });
        }
    }
    Object.values(perPost).forEach((s) => s.negative_items.sort((a, b) => b.likes - a.likes));
    return posts.map((p) => ({
        ...p,
        incident: pickVerdict(byItem.get(`post:${p.id}`)),
        incident_replies: perPost[p.id] || null,
        incident_score: engagementOf(p.engagement),
    }));
});

module.exports = { incidentSummary, incidentFeed, engagementOf };
