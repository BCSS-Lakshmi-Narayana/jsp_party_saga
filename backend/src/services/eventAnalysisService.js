/**
 * eventAnalysisService
 * Labels what an event collected (posts and their replies) with the SAME pipeline
 * as Mentions: analysisService.analyzeContent, the same stances, sentiments and topics.
 *
 * One post, one verdict: when a post is also in Mentions, the event takes the verdict
 * stored there (a hand-reviewed one always wins) instead of asking the model again.
 *
 * Posts are stored in `analyses`, like monitored-profile posts. Replies keep their
 * verdict in Comment.analysis, in the shape of Grievance.analysis.
 */
const Event = require('../models/Event');
const Content = require('../models/Content');
const Comment = require('../models/Comment');
const Analysis = require('../models/Analysis');
const Grievance = require('../models/Grievance');
const Keyword = require('../models/Keyword');
const Settings = require('../models/Settings');
const { runWithVerticals } = require('../config/verticals');
const { barePostId } = require('./eventMonitorService');

const MAX_ATTEMPTS = Number(process.env.MAX_ANALYSIS_ATTEMPTS || 6);
const MAX_LOADED = 2000;

const inEventData = (event, fn) => runWithVerticals([event.data_vertical || event.vertical || 'cg'], fn);

/** supportive | opposing | neutral | unrelated | pending: the words the Mentions cards use. */
const stanceGroup = (analysis) => {
  const s = analysis?.political_stance || analysis?.stance
    || analysis?.llm_analysis?.political_stance || analysis?.llm_analysis?.stance || '';
  if (!s) return 'pending';
  if (s.startsWith('pro_')) return 'supportive';
  if (s.startsWith('anti_')) return 'opposing';
  return s === 'unrelated' ? 'unrelated' : 'neutral';
};
const topicOf = (a) => a?.topic || a?.llm_analysis?.campaign_topic || null;

/** { 'analysis.a': 1 } -> { a: 1 } */
const nested = (update) => Object.fromEntries(
  Object.entries(update).map(([k, v]) => [k.replace(/^analysis\./, ''), v]),
);

const isPending = (d) => d.analysis_status !== 'complete' && d.analysis_status !== 'failed';
const mentionIds = (id) => [id, `x:keyword:${id}`, `youtube: keyword:${id} `, `facebook:post:${id}`, `facebook:keyword:${id}`, `instagram:keyword:${id}`].map(String);

/** Completed Mentions copies of these posts, by the platform's own post id. */
const mentionsFor = async (ids) => {
  if (!ids.length) return new Map();
  const rows = await Grievance.find({
    tweet_id: { $in: ids.flatMap(mentionIds) }, analysis_status: 'complete',
  }).select('tweet_id analysis manual_review').lean();
  return new Map(rows.map((g) => [barePostId(g.tweet_id), g]));
};

/** Store a Mentions verdict as this post's own. */
const copyMentionToPost = async (content, mention) => {
  const a = mention.analysis || {};
  const risk = a.risk_level === 'critical' ? 'high' : (a.risk_level || 'low');
  await Analysis.findOneAndUpdate({ content_id: content.id }, {
    $set: {
      risk_score: Math.round(a.risk_score || 0),
      risk_level: risk,
      sentiment: a.sentiment || 'neutral',
      intent: a.intent || 'unknown',
      explanation: a.explanation || '',
      triggered_keywords: a.triggered_keywords || [],
      llm_analysis: {
        ...(a.llm_analysis || {}),
        stance: a.stance, political_stance: a.political_stance || a.stance,
        sentiment: a.sentiment, generic_sentiment: a.generic_sentiment || a.sentiment,
        target_sentiment: a.target_sentiment, bsk_sentiment: a.target_sentiment,
        target_tone: a.target_tone, emotion: a.emotion, target: a.target, target_entity: a.target_entity,
        political_reasoning: a.political_reasoning, campaign_topic: a.topic, grievance_type: a.grievance_type,
      },
    },
    $setOnInsert: { vertical: content.vertical },
  }, { upsert: true });
  await Content.updateOne({ id: content.id }, {
    $set: {
      risk_score: a.risk_score || 0, risk_level: risk, sentiment: a.sentiment || 'neutral',
      analysis_status: 'complete', analysis_error: null, analysis_completed_at: new Date(),
      ...(mention.manual_review ? { manual_review: mention.manual_review } : {}),
    },
  }, { strict: false });
};

const analyzeReply = async (reply, parent) => {
  const { analyzeContent, isAnalysisComplete } = require('./analysisService');
  const { buildGrievanceAnalysisUpdate } = require('./grievanceService');
  const attempt = { analysis_last_attempt_at: new Date() };
  try {
    const data = await analyzeContent(reply.text, {
      platform: parent?.platform || 'x',
      skipForensics: true,
      // What the reply is about: most replies name nobody themselves.
      taggedKeyword: String(parent?.text || '').slice(0, 300),
      authorHandle: reply.author_channel_id || '',
      vertical: reply.vertical || undefined,
    });
    if (!isAnalysisComplete(data)) throw new Error((data?.analysis_incomplete_reasons || []).join(',') || 'incomplete');
    await Comment.updateOne({ id: reply.id }, {
      $set: {
        ...attempt, analysis: nested(buildGrievanceAnalysisUpdate(data, { text: reply.text })),
        sentiment: data.generic_sentiment || data.sentiment || 'neutral', analysis_status: 'complete', analysis_error: null,
      },
    });
    return true;
  } catch (err) {
    const attempts = (reply.analysis_attempts || 0) + 1;
    await Comment.updateOne({ id: reply.id }, {
      $set: {
        ...attempt, analysis_attempts: attempts, analysis_error: String(err.message).slice(0, 300),
        analysis_status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
      },
    });
    return false;
  }
};

const eventPostFilter = (event) => ({
  event_ids: event.id,
  ...(event.start_date ? { published_at: { $gte: new Date(event.start_date) } } : {}),
});

/** Label up to `limit` posts and replies of one event that have no verdict yet. */
const analyzeEvent = (event, { limit = 40 } = {}) => inEventData(event, async () => {
  const { performFullAnalysis } = require('./monitorService');
  const posts = await Content.find(eventPostFilter(event)).sort({ published_at: -1 }).limit(MAX_LOADED)
    .select('id content_id platform text vertical analysis_status manual_review').lean();
  const byId = new Map(posts.map((p) => [p.id, p]));
  const out = { posts: 0, replies: 0, from_mentions: 0, left: 0 };
  let budget = limit;

  // 1. Verdicts that already exist in Mentions.
  const mentions = await mentionsFor(posts.map((p) => p.content_id));
  for (const p of posts) {
    const m = mentions.get(String(p.content_id));
    if (!m || p.manual_review || !(isPending(p) || m.manual_review)) continue;
    await copyMentionToPost(p, m);
    p.analysis_status = 'complete';
    out.from_mentions += 1;
  }

  // 2. Posts.
  const waiting = posts.filter(isPending);
  if (waiting.length) {
    const settings = await Settings.findOne({ id: 'global_settings' });
    const keywords = await Keyword.find({ is_active: true });
    for (const p of waiting) {
      if (budget <= 0) break;
      budget -= 1;
      const content = await Content.findOne({ id: p.id });
      if (!content || !isPending(content)) continue;
      // No alert: these posts belong to the event page.
      if (await performFullAnalysis(content, settings, keywords, { skipAlert: true })) out.posts += 1;
    }
  }

  // 3. Replies, most liked first.
  const replies = await Comment.find({
    content_id: { $in: [...byId.keys()] }, analysis_status: { $nin: ['complete', 'failed'] },
  }).sort({ like_count: -1 }).limit(MAX_LOADED).lean();
  const replyMentions = await mentionsFor(replies.map((r) => r.comment_id));
  for (const r of replies) {
    const m = replyMentions.get(String(r.comment_id));
    if (m) {
      await Comment.updateOne({ id: r.id }, { $set: { analysis: m.analysis, sentiment: m.analysis?.sentiment || 'neutral', analysis_status: 'complete', ...(m.manual_review ? { manual_review: m.manual_review } : {}) } }, { strict: false });
      out.from_mentions += 1;
      continue;
    }
    if (budget <= 0) { out.left += 1; continue; }
    budget -= 1;
    if (await analyzeReply(r, byId.get(r.content_id))) out.replies += 1;
  }
  out.left += Math.max(0, waiting.length - out.posts);
  return out;
});

/** One pass over every running event; called by the analysis retry job. */
const analyzeActiveEvents = async ({ limit = 40 } = {}) => {
  const events = await Event.find({ status: 'active' }).sort({ start_date: -1 });
  for (const event of events) {
    try {
      const r = await analyzeEvent(event, { limit });
      if (r.posts || r.replies || r.from_mentions) console.log(`[EventAnalysis] "${event.name}": ${JSON.stringify(r)}`);
    } catch (err) {
      console.warn(`[EventAnalysis] "${event.name}" failed: ${err.message}`);
    }
  }
};

/** Counted with the unrelated ones on this event's page; the post keeps its own verdict elsewhere. */
const OFF_TOPIC = { political_stance: 'unrelated' };
const emptyCount = () => ({ total: 0, supportive: 0, opposing: 0, neutral: 0, unrelated: 0, pending: 0 });

/** Posts and replies of an event with their verdicts, and the totals the page and report show. */
const getEventSentiment = (event, posts) => inEventData(event, async () => {
  const ids = posts.map((p) => p.id);
  const [analyses, replies] = await Promise.all([
    Analysis.find({ content_id: { $in: ids } }).lean(),
    Comment.find({ content_id: { $in: ids } }).sort({ published_at: -1 }).limit(MAX_LOADED).lean(),
  ]);
  const byPost = new Map(analyses.map((a) => [a.content_id, a]));
  const count = { posts: emptyCount(), replies: emptyCount(), all: emptyCount() };
  const topics = new Map();
  const add = (kind, analysis) => {
    const g = stanceGroup(analysis);
    for (const c of [count[kind], count.all]) { c[g] += 1; if (g !== 'unrelated') c.total += 1; }
    const t = topicOf(analysis);
    if (t && g !== 'unrelated' && g !== 'pending') {
      const row = topics.get(t) || { topic: t, total: 0, supportive: 0, opposing: 0, neutral: 0 };
      row.total += 1; row[g] += 1; topics.set(t, row);
    }
  };
  const off = (d) => d.event_subjects?.[event.id] === 'off';
  for (const p of posts) add('posts', off(p) ? OFF_TOPIC : byPost.get(p.id));
  for (const r of replies) add('replies', off(r) ? OFF_TOPIC : r.analysis);
  return { byPost, replies, sentiment: { ...count, topics: [...topics.values()].sort((a, b) => b.total - a.total) } };
});

module.exports = { analyzeReply, analyzeEvent, analyzeActiveEvents, getEventSentiment, stanceGroup };
