const Event = require('../models/Event');
const Content = require('../models/Content');
const Alert = require('../models/Alert');
const Comment = require('../models/Comment');
const Keyword = require('../models/Keyword');

const youtubeService = require('./youtube.service');
const rapidApiXService = require('./rapidApiXService');
const rapidApiFacebookService = require('./rapidApiFacebookService');
const { analyzeContent, analyzeComment } = require('./analysisService');
const { textMatchesAnyKeyword } = require('./grievanceService');
const { preferCleanText } = require('../utils/textEncoding');

const normalizeText = (text) => String(text || '').toLowerCase();

// Cap how many keywords we hit per platform per scan to avoid API-quota blowups.
// Picks the highest-weighted keywords first.
const MAX_KEYWORDS_PER_SCAN = Number(process.env.EVENT_SCAN_MAX_KEYWORDS || 25);
// Cap how many items we keep per author per scan (kills copy-paste spam clusters).
const MAX_ITEMS_PER_AUTHOR = Number(process.env.EVENT_SCAN_MAX_PER_AUTHOR || 10);

// YouTube search costs 100 quota units a call (a direct key gets 10,000 a day),
// so an event's YouTube searches can be budgeted: only its first
// EVENT_YT_MAX_KEYWORDS keywords, at most once every EVENT_YT_INTERVAL_MINUTES.
// Unset / 0 = no limit (the old behaviour).
const YT_MAX_KEYWORDS = Number(process.env.EVENT_YT_MAX_KEYWORDS || 0);
const YT_INTERVAL_MINUTES = Number(process.env.EVENT_YT_INTERVAL_MINUTES || 0);
const lastYoutubeSearchAt = new Map();
const youtubeSearchDue = (event) => {
  if (!(YT_INTERVAL_MINUTES > 0)) return true;
  const last = lastYoutubeSearchAt.get(event.id);
  return !last || Date.now() - last >= YT_INTERVAL_MINUTES * 60 * 1000;
};

// Events: on X most of the conversation is in REPLIES to a few posts,
// and most replies never repeat a keyword ("trolls ki kuda limit untundi ra"),
// so search alone misses them. Each scan fetches the replies of the event's
// most-replied X posts (up to EVENT_X_REPLY_POSTS posts, each refreshed at most
// every EVENT_X_REPLY_REFRESH_MINUTES) and stores them as its comments.
const X_REPLY_POSTS = Number(process.env.EVENT_X_REPLY_POSTS || 5);
const X_REPLY_REFRESH_MINUTES = Number(process.env.EVENT_X_REPLY_REFRESH_MINUTES || 30);
const lastRepliesAt = new Map();

// Dated events (with a start_date): deeper X search (Top + several pages of
// Latest per query), and the threads the event started from (Event.analysis.x_threads, tweet
// ids): every reply (conversation_id:) is stored as a reply of that post and
// every quote tweet (quoted_tweet_id:) as a post, with no keyword needed —
// they are the event by definition. Threads are re-read at most every
// EVENT_X_THREAD_REFRESH_MINUTES.
const X_SEARCH_PAGES = Number(process.env.EVENT_X_SEARCH_PAGES || 2);
const X_THREAD_PAGES = Number(process.env.EVENT_X_THREAD_PAGES || 6);
const X_THREAD_REFRESH_MINUTES = Number(process.env.EVENT_X_THREAD_REFRESH_MINUTES || 20);
const lastThreadsAt = new Map();
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const collectXReplies = async (event) => {
  const vertical = event.data_vertical || event.vertical || null;
  const posts = await Content.find({
    event_ids: event.id, platform: 'x', 'engagement.comments': { $gt: 0 }, ...(vertical ? { vertical } : {}),
    ...(event.start_date ? { published_at: { $gte: new Date(event.start_date) } } : {})
  }).sort({ 'engagement.comments': -1 }).limit(X_REPLY_POSTS * 4).select('id content_id vertical').lean();

  let added = 0;
  let fetched = 0;
  for (const post of posts) {
    if (fetched >= X_REPLY_POSTS) break;
    const last = lastRepliesAt.get(post.id);
    if (last && Date.now() - last < X_REPLY_REFRESH_MINUTES * 60 * 1000) continue;
    lastRepliesAt.set(post.id, Date.now());
    fetched += 1;

    const replies = await rapidApiXService.fetchTweetComments(post.content_id);
    for (const r of replies) {
      if (!r?.id || !String(r.text || '').trim()) continue;
      if (await Comment.exists({ comment_id: r.id })) continue;
      // A reply that names a keyword is usually collected as a post already: not counted twice.
      if (await Content.exists({ platform: 'x', content_id: r.id })) continue;
      try {
        await Comment.create({
          content_id: post.id,
          video_id: post.content_id,
          comment_id: r.id,
          author_channel_id: r.handle || 'unknown',
          author_display_name: r.name || r.handle || 'Unknown',
          author_profile_image: r.avatar,
          text: r.text,
          like_count: Number(r.likes || 0),
          published_at: r.created_at ? new Date(r.created_at) : new Date(),
          sentiment: 'neutral',
          threat_score: 0,
          is_threat: false,
          ...(post.vertical ? { vertical: post.vertical } : {})
        });
        added += 1;
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
  }
  return added;
};

/** The platform's own post id inside a Mentions id ("x:keyword:12", "youtube: keyword:ab ", "facebook:post:34"). */
const barePostId = (id) => String(id || '').replace(/^(x|youtube|facebook|instagram):\s*(keyword|post):/, '').trim();

/**
 * Posts already in Mentions that fit the event join it, with no search call. They include
 * platforms an event's own search could not reach (YouTube's daily quota).
 */
const adoptMentions = async ({ event, keepText }) => {
  const Grievance = require('../models/Grievance');
  const platforms = event.platforms?.length ? event.platforms : ['youtube', 'x', 'facebook'];
  const needles = [...new Set([
    ...(event.keywords || []).map((k) => k.keyword),
    ...matchAllRules(event).map((words) => [...words].sort((a, b) => b.length - a.length)[0]),
  ].filter(Boolean))].map((w) => String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!needles.length || !event.start_date) return 0;
  const rows = await Grievance.find({
    platform: { $in: platforms }, is_active: { $ne: false },
    post_date: { $gte: event.start_date, ...(event.end_date ? { $lte: event.end_date } : {}) },
    'content.text': { $regex: needles.join('|'), $options: 'i' },
  }).select('tweet_id tweet_url platform posted_by content engagement post_date vertical context.quoted').lean();
  let added = 0;
  for (const g of rows) {
    const text = g.content?.full_text || g.content?.text || '';
    if (!keepText(text)) continue;
    const contentId = barePostId(g.tweet_id);
    if (await Content.exists({ platform: g.platform, content_id: contentId, event_ids: event.id })) continue;
    const e = g.engagement || {};
    const quoted = g.context?.quoted;
    const { isNew } = await upsertEventContent({
      eventId: event.id,
      vertical: event.data_vertical || null,
      platform: g.platform,
      contentId,
      payload: {
        source_id: null,
        content_url: g.tweet_url || g.posted_by?.handle || contentId,
        text,
        author: g.posted_by?.display_name || g.posted_by?.handle || 'Unknown',
        author_handle: g.posted_by?.handle || 'unknown',
        published_at: g.post_date,
        engagement: { views: Number(e.views || 0), likes: Number(e.likes || 0), retweets: Number(e.retweets || 0), comments: Number(e.replies || 0) },
        media: (g.content?.media || []).map((m) => ({
          type: ['photo', 'video', 'animated_gif'].includes(m.type) ? m.type : 'photo',
          url: m.original_url || m.url, video_url: m.original_video_url || m.video_url, preview_url: m.preview_url,
        })),
        ...(quoted?.content?.text ? { quoted_content: { text: quoted.content.text, author_name: quoted.posted_by?.display_name, author_handle: quoted.posted_by?.handle } } : {}),
      },
    });
    if (isNew) added += 1;
  }
  return added;
};

const nowUtc = () => new Date();

const getActiveEvents = async () => {
  const now = nowUtc();
  const events = await Event.find({ status: { $ne: 'archived' } }).sort({ start_date: 1 });
  return events.filter((e) => now >= e.start_date && now <= e.end_date);
};

const autoArchiveEndedEvents = async () => {
  const now = nowUtc();
  const ended = await Event.find({
    status: { $ne: 'archived' },
    auto_archive: true,
    end_date: { $lt: now }
  });

  for (const event of ended) {
    event.status = 'archived';
    event.archived_at = now;
    await event.save();
  }

  return { archived: ended.length };
};

// Pick the keywords we will hit the search API with, capped by weight desc.
// Each is wrapped in quotes so X / FB / YT treat multi-word phrases as a unit.
const pickSearchQueries = (mergedKeywords) => {
  const sorted = [...mergedKeywords].sort((a, b) => (b.weight || 0) - (a.weight || 0));
  const queries = [];
  const seen = new Set();
  for (const k of sorted) {
    const kw = String(k.keyword || '').trim();
    if (!kw) continue;
    const key = normalizeText(kw);
    if (seen.has(key)) continue;
    seen.add(key);
    queries.push(kw.includes(' ') ? `"${kw}"` : kw);
    if (queries.length >= MAX_KEYWORDS_PER_SCAN) break;
  }
  return queries;
};

const computeEventThresholds = (settings, event) => {
  const globalHigh = settings?.high_risk_threshold ?? settings?.risk_threshold_high ?? 70;
  const globalMedium = settings?.medium_risk_threshold ?? settings?.risk_threshold_medium ?? 40;

  // Apply lower thresholds during active events by default.
  const loweredHigh = Math.max(0, globalHigh - 10);
  const loweredMedium = Math.max(0, globalMedium - 10);

  return {
    high: event?.high_risk_threshold ?? loweredHigh,
    medium: event?.medium_risk_threshold ?? loweredMedium
  };
};

const mergeKeywords = (globalKeywordDocs, event) => {
  const merged = [...(globalKeywordDocs || [])];

  const eventKeywords = (event?.keywords || [])
    .map((k) => {
      if (!k) return null;
      const keyword = typeof k === 'string' ? k : k.keyword;
      if (!keyword) return null;
      return {
        keyword: String(keyword).trim(),
        category: 'other',
        language: k.language || 'all',
        weight: 10
      };
    })
    .filter((k) => k && k.keyword);

  merged.push(...eventKeywords);

  // Deduplicate by lower-cased keyword
  const seen = new Set();
  return merged.filter((k) => {
    const key = normalizeText(k.keyword);
    if (!key) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * `vertical`: where an event that keeps its content apart (Event.data_vertical,
 * e.g. 'ext') stores it. Only that vertical is searched for an existing copy, so
 * the client's own copy of a post is never tagged with the event; and because
 * {platform, content_id} is unique across verticals, a post the client already
 * holds cannot be copied — it is skipped (`skipped: true`), never moved.
 */
const upsertEventContent = async ({ eventId, platform, contentId, payload, vertical = null }) => {
  const existing = await Content.findOne({ platform, content_id: contentId, ...(vertical ? { vertical } : {}) });

  if (!existing) {
    try {
      const created = await Content.create({
        ...payload,
        platform,
        content_id: contentId,
        event_ids: [eventId],
        ...(vertical ? { vertical } : {})
      });
      return { content: created, isNew: true };
    } catch (err) {
      if (vertical && err && err.code === 11000) return { content: null, isNew: false, skipped: true };
      throw err;
    }
  }

  const updatedEventIds = Array.isArray(existing.event_ids) ? existing.event_ids : [];
  if (!updatedEventIds.includes(eventId)) updatedEventIds.push(eventId);

  existing.event_ids = updatedEventIds;

  // Best-effort engagement history
  if (payload.engagement) {
    existing.engagement = { ...existing.engagement, ...payload.engagement };
    existing.engagement_history = existing.engagement_history || [];
    existing.engagement_history.push({
      timestamp: new Date(),
      views: existing.engagement.views,
      likes: existing.engagement.likes,
      comments: existing.engagement.comments
    });
  }

  // Prefer latest text, unless the provider sent back a double-encoded copy of it
  if (payload.text) existing.text = preferCleanText(payload.text, existing.text);
  if (payload.published_at) existing.published_at = payload.published_at;

  // Safeguard Author Updates: Don't overwrite valid author with "Unknown"
  const isUnknown = (val) => !val || String(val).trim().toLowerCase() === 'unknown' || String(val).trim().toLowerCase() === 'unknown user';

  if (payload.author && (!isUnknown(payload.author) || isUnknown(existing.author))) {
    existing.author = payload.author;
  }
  if (payload.author_handle && (!isUnknown(payload.author_handle) || isUnknown(existing.author_handle))) {
    existing.author_handle = payload.author_handle;
  }

  if (payload.content_url) existing.content_url = payload.content_url;
  if (payload.thumbnails) existing.thumbnails = payload.thumbnails;
  if (payload.duration) existing.duration = payload.duration;
  if (payload.tags) existing.tags = payload.tags;
  if (payload.media) existing.media = payload.media;
  if (payload.quoted_content) {
    // Only overwrite if new one is valid (not Unknown) or if existing is already Unknown/missing
    const isNewUnknown = !payload.quoted_content.author_name || payload.quoted_content.author_name === 'Unknown';
    const isExistingUnknown = !existing.quoted_content || !existing.quoted_content.author_name || existing.quoted_content.author_name === 'Unknown';

    if (!isNewUnknown || isExistingUnknown) {
      existing.quoted_content = payload.quoted_content;
    }
  }
  if (payload.url_cards) existing.url_cards = payload.url_cards;
  if (payload.scraped_content) existing.scraped_content = payload.scraped_content;
  if (payload.raw_data) existing.raw_data = payload.raw_data;

  await existing.save();
  return { content: existing, isNew: false };
};

const maybeCreatePriorityAlert = async ({ event, content, analysis, analysisData, reason }) => {
  if (!analysis && !analysisData) return null;

  const effective = analysisData || analysis;

  const shouldAlert = ['MEDIUM', 'HIGH'].includes(String(effective.risk_level || '').toUpperCase());
  if (!shouldAlert) return null;

  const existing = await Alert.findOne({ content_id: content.id, event_id: event.id });
  if (existing) return existing;

  const riskLevel = String(effective.risk_level || '').toUpperCase() === 'HIGH' ? 'high' : 'medium';

  return await Alert.create({
    content_id: content.id,
    analysis_id: analysis.id,
    event_id: event.id,
    risk_level: riskLevel,
    published_at: content.published_at || null,
    title: `Event Priority: ${event.name}`,
    description: effective.explanation || 'Event-related risk signal detected.',
    threat_details: {
      intent: effective.intent || 'Unknown',
      reasons: effective.reasons || [],
      highlights: effective.highlights || [],
      risk_score: effective.risk_score || 0,
      confidence: effective.confidence || 0
    },
    violated_policies: effective.violated_policies || [],
    legal_sections: effective.legal_sections || [],
    classification_explanation: effective.explanation || '',
    ml_analysis: effective.ml_analysis || null,
    llm_analysis: effective.llm_analysis || null,
    campaign_topic: effective.topic || null,
    campaign_topic_taxonomy_version: effective.topic_taxonomy_version || null,
    content_url: content.content_url,
    platform: content.platform,
    author: content.author,
    is_priority: true,
    priority_reason: reason || ''
  });
};

/**
 * An event can add all-words rules (Event.analysis.match_all), e.g.
 * "rukmini scam": a post is kept when it contains every word, in any order
 * ("SCAM CHESINA KOTA RUKMINI"), which a phrase cannot catch.
 * On X each rule is also searched as an unquoted query (all words, anywhere).
 */
const matchAllRules = (event) => (event.analysis?.match_all || [])
  .map((r) => String(r || '').toLowerCase().normalize('NFKC').split(/\s+/).filter(Boolean))
  .filter((words) => words.length > 0);
const matchesAllWords = (text, rules) => {
  if (!rules.length || !text) return false;
  const t = String(text).toLowerCase().normalize('NFKC');
  return rules.some((words) => words.every((w) => t.includes(w)));
};

/** How a tweet is stored as event content. */
const xPayload = (t) => ({
  source_id: null,
  content_url: t.url,
  text: t.text || '',
  author: t.author || t.author_handle || 'Unknown',
  author_handle: t.author_handle || 'unknown',
  published_at: t.created_at ? new Date(t.created_at) : new Date(),
  engagement: {
    views: Number(t.metrics?.views || 0),
    // normalizeTweet reports like / retweet / reply (singular); accept both spellings.
    likes: Number(t.metrics?.like ?? t.metrics?.likes ?? 0),
    retweets: Number(t.metrics?.retweet ?? t.metrics?.retweets ?? 0),
    comments: Number(t.metrics?.reply ?? t.metrics?.replies ?? 0)
  },
  media: t.media || [],
  quoted_content: t.quoted_content,
  raw_data: t.raw_data,
  url_cards: t.url_cards || [],
  scraped_content: t.media && t.media.length > 0 ? `Media Count: ${t.media.length}` : ''
});

const scanEventOnce = async ({ event, settings }) => {
  const thresholds = computeEventThresholds(settings, event);
  // An event is about ONE topic: it searches and matches on its OWN keywords
  // only. The global keyword list (leader names, "Sai sarkar", …) used to be
  // merged in at a higher weight, so the query cap filled with global terms,
  // the event's own keywords were never searched, and any post naming the CM
  // was kept as event content.
  const keywordDocs = mergeKeywords([], event);

  const searchQueries = pickSearchQueries(keywordDocs);
  if (searchQueries.length === 0) {
    console.warn(`[EventScan] No active keywords for event "${event.name}" — skipping scan.`);
    return { scanned: 0, ingested: 0, alerts: 0 };
  }

  let ingested = 0;
  let alerts = 0;
  let scanned = 0;
  const perAuthor = new Map();
  const seenIds = new Set();

  const allWordRules = matchAllRules(event);
  const shouldKeep = (text, authorHandle) => {
    if (!textMatchesAnyKeyword(text, keywordDocs) && !matchesAllWords(text, allWordRules)) return false;
    const author = String(authorHandle || '').toLowerCase();
    const count = perAuthor.get(author) || 0;
    if (count >= MAX_ITEMS_PER_AUTHOR) return false;
    perAuthor.set(author, count + 1);
    return true;
  };

  const tweetMediaCache = new Map();
  const getHandleMediaMap = async (handle) => {
    if (!handle) return null;
    const cleanHandle = String(handle).replace('@', '').trim();
    if (!cleanHandle) return null;

    if (tweetMediaCache.has(cleanHandle)) return tweetMediaCache.get(cleanHandle);

    try {
      const result = await rapidApiXService.fetchUserTweets(cleanHandle);
      const tweets = Array.isArray(result) ? result : (result.tweets || []);
      const map = new Map();
      for (const t of tweets) {
        if (t?.id) map.set(t.id, t);
      }
      tweetMediaCache.set(cleanHandle, map);
      return map;
    } catch (error) {
      console.warn(`[EventScan] Failed to hydrate media for @${cleanHandle}:`, error.message);
      tweetMediaCache.set(cleanHandle, null);
      return null;
    }
  };

  const platforms = event.platforms && event.platforms.length > 0 ? event.platforms : ['youtube', 'x', 'facebook'];

  // An event with a start date keeps only what was posted since then: search
  // APIs (YouTube especially) also return years-old posts.
  const windowStart = event.start_date ? new Date(event.start_date) : null;
  const inWindow = (d) => !windowStart || !d || new Date(d) >= windowStart;
  let replies = 0;

  try {
    const adopted = await adoptMentions({ event, keepText: (t) => textMatchesAnyKeyword(t, keywordDocs) || matchesAllWords(t, allWordRules) });
    if (adopted) console.log(`[EventScan] "${event.name}": ${adopted} posts taken from Mentions`);
    ingested += adopted;
  } catch (error) {
    console.error(`[EventMonitor] Mentions for event ${event.name}: ${error.message}`);
  }

  // X / Twitter — one search per keyword, post-fetch text-match + per-author cap
  if (platforms.includes('x')) {
    const xQueries = [...searchQueries, ...allWordRules.map((words) => words.join(' '))];
    const searchX = async (q) => {
      if (!windowStart) return rapidApiXService.searchTweets(q);
      const since = isoDay(windowStart);
      const [top, latest] = await Promise.all([
        rapidApiXService.searchTweetsPaged(q, { since, type: 'Top', pages: 1 }),
        rapidApiXService.searchTweetsPaged(q, { since, type: 'Latest', pages: X_SEARCH_PAGES }),
      ]);
      const ids = new Set(top.map((t) => t.id));
      return [...top, ...latest.filter((t) => !ids.has(t.id))];
    };
    for (const q of xQueries) {
      try {
        const tweets = await searchX(q);
        scanned += tweets.length;

        for (const t of tweets) {
          if (!t?.id || seenIds.has(`x:${t.id}`)) continue;
          seenIds.add(`x:${t.id}`);
          if (!inWindow(t.created_at)) continue;

          if (!shouldKeep(t.text, t.author_handle)) continue;

          // (Not for dated events: one extra call + 1.5 s per kept post made a scan take an hour.)
          if (!windowStart && (!t.media || t.media.length === 0) && t.author_handle) {
            await new Promise(r => setTimeout(r, 1500));
            const mediaMap = await getHandleMediaMap(t.author_handle);
            const enriched = mediaMap?.get(t.id);
            if (enriched?.media?.length) {
              t.media = enriched.media;
              if (!t.quoted_content && enriched.quoted_content) t.quoted_content = enriched.quoted_content;
              if ((!t.url_cards || t.url_cards.length === 0) && enriched.url_cards) t.url_cards = enriched.url_cards;
            }
          }

          const { isNew } = await upsertEventContent({
            eventId: event.id,
            vertical: event.data_vertical || null,
            platform: 'x',
            contentId: t.id,
            payload: xPayload(t)
          });

          if (isNew) ingested++;
        }
      } catch (error) {
        console.error(`[EventMonitor] X search "${q}" for event ${event.name}: ${error.message}`);
      }
    }
  }

  if (platforms.includes('x') && (event.analysis?.x_threads || []).length) {
    const last = lastThreadsAt.get(event.id);
    if (!last || Date.now() - last >= X_THREAD_REFRESH_MINUTES * 60 * 1000) {
      lastThreadsAt.set(event.id, Date.now());
      const vertical = event.data_vertical || event.vertical || null;
      for (const rootId of event.analysis.x_threads) {
        try {
          // Quote tweets: each is a post that spreads the original.
          const quotes = await rapidApiXService.searchTweetsPaged(`quoted_tweet_id:${rootId}`, { type: 'Latest', pages: X_THREAD_PAGES });
          let q = 0;
          for (const t of quotes) {
            if (!t?.id || seenIds.has(`x:${t.id}`) || !inWindow(t.created_at)) continue;
            seenIds.add(`x:${t.id}`);
            const { isNew } = await upsertEventContent({ eventId: event.id, vertical: event.data_vertical || null, platform: 'x', contentId: t.id, payload: xPayload(t) });
            if (isNew) { ingested++; q += 1; }
          }
          // Replies anywhere in the thread: stored as replies of the root post.
          const root = await Content.findOne({ platform: 'x', content_id: rootId, ...(vertical ? { vertical } : {}) }).select('id content_id vertical').lean();
          let r = 0;
          if (root) {
            const thread = await rapidApiXService.searchTweetsPaged(`conversation_id:${rootId}`, { type: 'Latest', pages: X_THREAD_PAGES });
            for (const t of thread) {
              if (!t?.id || t.id === rootId || !String(t.text || '').trim()) continue;
              if (await Comment.exists({ comment_id: t.id })) continue;
              if (await Content.exists({ platform: 'x', content_id: t.id })) continue;
              try {
                await Comment.create({
                  content_id: root.id, video_id: rootId, comment_id: t.id,
                  author_channel_id: t.author_handle || 'unknown', author_display_name: t.author || t.author_handle || 'Unknown',
                  text: t.text, like_count: Number(t.metrics?.like ?? t.metrics?.likes ?? 0),
                  published_at: t.created_at ? new Date(t.created_at) : new Date(),
                  sentiment: 'neutral', threat_score: 0, is_threat: false,
                  ...(root.vertical ? { vertical: root.vertical } : {})
                });
                r += 1;
              } catch (err) {
                if (err?.code !== 11000) throw err;
              }
            }
          } else {
            console.warn(`[EventScan] "${event.name}": thread ${rootId} is not collected yet — its replies wait for the next scan`);
          }
          replies += r;
          console.log(`[EventScan] "${event.name}": thread ${rootId} → ${q} new quote posts, ${r} new replies`);
        } catch (error) {
          console.error(`[EventMonitor] X thread ${rootId} for event ${event.name}: ${error.message}`);
        }
      }
    }
  }

  if (platforms.includes('x')) {
    try {
      replies += await collectXReplies(event);
      if (replies) console.log(`[EventScan] "${event.name}": ${replies} new X replies`);
    } catch (error) {
      console.error(`[EventMonitor] X replies for event ${event.name}: ${error.message}`);
    }
  }

  // YouTube — one search per keyword, post-fetch text-match + per-author cap
  if (platforms.includes('youtube') && youtubeSearchDue(event)) {
    lastYoutubeSearchAt.set(event.id, Date.now());
    const ytQueries = YT_MAX_KEYWORDS > 0 ? searchQueries.slice(0, YT_MAX_KEYWORDS) : searchQueries;
    for (const q of ytQueries) {
      try {
        const videos = await youtubeService.searchVideos(q, windowStart ? { publishedAfter: windowStart.toISOString() } : {});
        scanned += videos.length;

        for (const v of videos) {
          if (!v?.id || seenIds.has(`yt:${v.id}`)) continue;
          seenIds.add(`yt:${v.id}`);
          if (!inWindow(v.publishedAt)) continue;
          const text = `${v.title || ''}\n${v.description || ''}`.trim();
          if (!shouldKeep(text, v.channelId)) continue;

          const { content, isNew } = await upsertEventContent({
            eventId: event.id,
            vertical: event.data_vertical || null,
            platform: 'youtube',
            contentId: v.id,
            payload: {
              source_id: null,
              content_url: `https://www.youtube.com/watch?v=${v.id}`,
              text: text || v.title || 'Untitled',
              author: v.channelTitle || 'Unknown',
              author_handle: v.channelId || 'unknown',
              published_at: v.publishedAt ? new Date(v.publishedAt) : new Date(),
              duration: v.duration,
              thumbnails: v.thumbnails,
              tags: v.tags,
              category_id: v.categoryId,
              engagement: {
                views: Number(v.statistics?.viewCount || 0),
                likes: Number(v.statistics?.likeCount || 0),
                comments: Number(v.statistics?.commentCount || 0)
              },
              media: [{
                url: `https://www.youtube.com/watch?v=${v.id}`,
                type: 'video'
              }]
            }
          });

          if (isNew) ingested++;
          if (!content) continue;   // held by a client, not this event

          try {
            const comments = await youtubeService.getVideoComments(v.id, 50);
            for (const c of comments) {
              const existing = await Comment.findOne({ comment_id: c.id });
              if (existing) continue;

              await Comment.create({
                content_id: content.id,
                video_id: v.id,
                comment_id: c.id,
                author_channel_id: c.authorChannelId,
                author_display_name: c.authorDisplayName,
                author_profile_image: c.authorProfileImageUrl,
                text: c.textDisplay,
                like_count: c.likeCount,
                published_at: c.publishedAt ? new Date(c.publishedAt) : new Date(),
                sentiment: 'neutral',
                threat_score: 0,
                is_threat: false,
                ...(content.vertical ? { vertical: content.vertical } : {})
              });
            }
          } catch {
            // Ignore comment ingestion failures
          }
        }
      } catch (error) {
        if (error.code === 403 || (error.message && error.message.includes('quota'))) {
          console.warn(`[EventMonitor] YouTube quota exceeded — skipping rest of YouTube scan for "${event.name}".`);
          break;
        }
        console.error(`[EventMonitor] YouTube search "${q}" for event ${event.name}: ${error.message}`);
      }
    }
  }

  // Facebook — one search per keyword, post-fetch text-match + per-author cap
  if (platforms.includes('facebook')) {
    for (const q of searchQueries) {
      try {
        const posts = await rapidApiFacebookService.searchPosts(q);
        scanned += posts.length;

        for (const p of posts) {
          if (!p?.id || seenIds.has(`fb:${p.id}`)) continue;
          seenIds.add(`fb:${p.id}`);
          if (!inWindow(p.created_at)) continue;
          if (!shouldKeep(p.text, p.author_handle || p.author)) continue;

          const { content, isNew } = await upsertEventContent({
            eventId: event.id,
            vertical: event.data_vertical || null,
            platform: 'facebook',
            contentId: p.id,
            payload: {
              source_id: null,
              content_url: p.url || `https://facebook.com/${p.id}`,
              text: p.text || '',
              author: p.author || 'Unknown',
              author_handle: p.author_handle || 'unknown',
              published_at: p.created_at ? new Date(p.created_at) : new Date(),
              engagement: {
                views: Number(p.metrics?.views || 0),
                likes: Number(p.metrics?.likes || 0),
                comments: Number(p.metrics?.comments || 0),
                retweets: Number(p.metrics?.shares || 0)
              }
            }
          });

          if (isNew) ingested++;
          if (!content) continue;   // held by a client, not this event

          try {
            if (p.metrics?.comments > 0) {
              const comments = await rapidApiFacebookService.fetchPostComments(p.id, 30);
              for (const c of comments) {
                const existing = await Comment.findOne({ comment_id: c.id });
                if (existing) continue;

                await Comment.create({
                  content_id: content.id,
                  video_id: p.id,
                  comment_id: c.id,
                  author_channel_id: c.author_id || 'unknown',
                  author_display_name: c.author_name || 'Unknown',
                  author_profile_image: c.author_image,
                  text: c.text,
                  like_count: c.likes || 0,
                  published_at: c.created_at ? new Date(c.created_at) : new Date(),
                  sentiment: 'neutral',
                  threat_score: 0,
                  is_threat: false,
                  ...(content.vertical ? { vertical: content.vertical } : {})
                });
              }
            }
          } catch {
            // Ignore comment ingestion failures
          }
        }
      } catch (error) {
        console.error(`[EventMonitor] Facebook search "${q}" for event ${event.name}: ${error.message}`);
      }
    }
  }

  event.last_polled_at = new Date();
  if (event.status !== 'active') event.status = 'active';
  await event.save();

  return { scanned, ingested, alerts, replies };
};

const shouldPollEvent = (event, pollingIntervalMinutes) => {
  if (!pollingIntervalMinutes) return true;
  if (!event.last_polled_at) return true;
  const last = new Date(event.last_polled_at).getTime();
  const now = Date.now();
  return now - last >= pollingIntervalMinutes * 60 * 1000;
};

module.exports = {
  getActiveEvents,
  autoArchiveEndedEvents,
  scanEventOnce,
  shouldPollEvent,
  upsertEventContent,
  matchAllRules,
  matchesAllWords,
  adoptMentions,
  barePostId,
};
