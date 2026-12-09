/**
 * eventIncidentAnalysisService — analysis for an incident event.
 * ─────────────────────────────────────────────────────────────────────
 * An event with `analysis.mode: 'incident'` watches something other than the
 * client — e.g. "negative posts and comments about the Mahesh Babu Foundation".
 * The client-politics analysis (stance towards the client party) means nothing
 * for that, so every post AND comment the event collects is read here for:
 *
 *   about      is it really about the subject (not another "MB Foundation")
 *   sentiment  towards the subject: negative / neutral / supportive
 *   category   for a negative item, which kind of allegation (Event.analysis.categories)
 *   severity   low / medium / high
 *   evidence   the words that show it — checked to be in the item; a
 *              negative or supportive verdict without them becomes neutral
 *   summary    one line in English
 *
 * Items are sent to the model in small batches (comments are short and
 * numerous). Results go to EventItemAnalysis, in the event's data vertical.
 *
 * Runs from the monitoring loop after each event scan, a bounded number of
 * items per cycle, so a large backlog is worked through over several cycles
 * without starving the rest of the pipeline.
 */
const Content = require('../models/Content');
const Comment = require('../models/Comment');
const EventItemAnalysis = require('../models/EventItemAnalysis');
const { chatJson, withForcedProvider } = require('./llmProvider');
const { runWithVerticals } = require('../config/verticals');

const num = (name, fallback) => {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v > 0 ? v : fallback;
};
const BATCH = num('EVENT_ANALYSIS_BATCH', 8);              // items per model call
const PER_CYCLE = num('EVENT_ANALYSIS_PER_CYCLE', 64);     // items per event per monitoring cycle
const TIMEOUT_MS = num('EVENT_ANALYSIS_TIMEOUT_MS', 180000);
const TEXT_CHARS = 700;
/** Optional: a different model / Ollama host for this analysis (default: the pipeline's). */
const MODEL = process.env.EVENT_ANALYSIS_MODEL || undefined;
const BASE_URL = process.env.EVENT_ANALYSIS_OLLAMA_URL || undefined;
const READ_BY = MODEL || process.env.OLLAMA_MODEL || 'default model';

const SENTIMENTS = ['negative', 'neutral', 'supportive'];
const SEVERITIES = ['low', 'medium', 'high'];

/** Where this event's posts, comments and analyses live. */
const dataVerticalOf = (event) => event.data_vertical || event.vertical || 'cg';

/** Run `fn` scoped to the event's data — needed inside a request, where the user's own vertical would hide it. */
const inEventData = (event, fn) => runWithVerticals([dataVerticalOf(event)], fn);

/* ── the prompt ─────────────────────────────────────────────────────────── */

const defaultExamples = (cats) => [
    `"Odiyamma bob gaadi trust lo intha scam haa 🙄" → about true, negative, category "${cats[0] || 'allegation'}", severity medium, evidence "trust lo intha scam haa", summary "Mocks the trust as a scam"`,
    '"Mahesh Anna foundation saved 4000+ kids, stop spreading fake news" → about true, supportive, evidence "stop spreading fake news", summary "Defends the foundation\'s record"',
];

const buildPrompt = (event, items) => {
    const a = event.analysis || {};
    const cats = (a.categories || []).filter(Boolean);
    // Worked examples for this incident (Event.analysis.examples), else generic ones.
    const examples = (a.examples || []).filter(Boolean).length ? a.examples.filter(Boolean) : defaultExamples(cats);
    return `You read social media posts and comments (Telugu, English, romanised Telugu, Hindi) about ONE subject and judge how each treats it.

Subject: ${a.subject || event.name}
${a.context ? `Background: ${a.context}\n` : ''}
For EACH item give:
"about": true only if the item is really about the subject (the foundation, its work, the allegations against it). false if it is about something else that shares a word (another person named Mahesh, another foundation, a film), or only carries a hashtag.
"sentiment" towards the subject:
  "negative"   accuses, questions, mocks or attacks it: scam, fraud, cheating, misuse of money, negligence, denied or bad treatment, a victim's complaint, demands for action against it
  "supportive" defends or praises it, thanks it, says the allegations are false or a smear
  "neutral"    reports without taking a side, asks for facts, or is not about it
"category": for a negative item, the closest of: ${cats.length ? cats.map((c) => `"${c}"`).join(', ') : '"allegation", "criticism", "abuse"'}; otherwise null.
"severity": "high" for a direct allegation of crime, fraud, death or serious harm; "medium" for accusations or anger; "low" for mild criticism or mockery.
"evidence": copy the exact words from the item that show the sentiment. Use "" if there are none — then sentiment MUST be "neutral".
"summary": one short line in English saying what the item claims.
"language": "te", "en", "hi" or "other".
Sarcasm reverses literal words ("great charity 👏 children are suffering" is negative).
A REPLY is shown with the post it answers. Judge the reply's OWN stance towards the subject: it is "about" the subject when that conversation is. Agreeing with or adding to an attack on the subject is negative; calling the attack fake, saying it was someone else, or abusing the person who attacked is supportive. Evidence must be words from the reply itself.

Examples:
${examples.map((e) => `- ${e}`).join('\n')}

Items:
${items.map((it) => (it.parent
        ? `[${it.n}] reply to the post """${it.parent}""": """${it.text}"""`
        : `[${it.n}] """${it.text}"""`)).join('\n')}

Reply with JSON only, one entry per item:
{"items":[{"n":<item number>,"about":<true or false>,"sentiment":"<negative | neutral | supportive>","category":<"category" or null>,"severity":"<low | medium | high>","evidence":"<exact words or empty>","summary":"<one line>","language":"<te | en | hi | other>"}]}`;
};

/* ── evidence check ─────────────────────────────────────────────────────── */

const squash = (t) => String(t || '').toLowerCase().replace(/[\s"'“”‘’.,!?:;()\-–—…🙄]+/g, ' ').trim();
/** The quote must really be in the item: verbatim, or at least 80% of its words. */
const hasEvidence = (quote, text) => {
    const q = squash(quote);
    if (q.length < 3) return false;
    const t = squash(text);
    if (t.includes(q)) return true;
    const words = q.split(' ').filter((w) => w.length > 1);
    return words.length > 0 && words.filter((w) => t.includes(w)).length / words.length >= 0.8;
};

/**
 * Read one batch. Returns a verdict per input item (by position); an item the
 * model skipped gets null and is retried on a later cycle.
 */
const readBatch = async (event, batch) => {
    const items = batch.map((b, i) => ({
        n: i + 1,
        text: String(b.text || '').replace(/\s+/g, ' ').slice(0, TEXT_CHARS),
        // A reply is judged with the post it answers ("trolls ki kuda limit untundi ra" means nothing alone).
        parent: b.parent_text ? String(b.parent_text).replace(/\s+/g, ' ').slice(0, 280) : null,
    }));
    const out = await withForcedProvider('ollama', () => chatJson({
        prompt: buildPrompt(event, items),
        temperature: 0,
        maxTokens: 220 * items.length,
        timeoutMs: TIMEOUT_MS,
        model: MODEL,
        baseUrl: BASE_URL,
    }));
    const rows = Array.isArray(out?.items) ? out.items : [];
    const cats = new Set((event.analysis?.categories || []).filter(Boolean));
    return items.map((it) => {
        const r = rows.find((x) => Number(x?.n) === it.n);
        if (!r) return null;
        const about = r.about === true || String(r.about).toLowerCase() === 'true';
        let sentiment = SENTIMENTS.includes(String(r.sentiment)) ? String(r.sentiment) : 'neutral';
        const evidence = String(r.evidence || '').trim();
        // A side is taken only on words that are really in the item, and only if it is about the subject.
        if (!about || (sentiment !== 'neutral' && !hasEvidence(evidence, it.text))) sentiment = 'neutral';
        const category = sentiment === 'negative' && r.category
            ? (cats.size ? (cats.has(String(r.category)) ? String(r.category) : 'other') : String(r.category).slice(0, 40))
            : null;
        return {
            about,
            sentiment,
            category,
            severity: sentiment === 'negative' && SEVERITIES.includes(String(r.severity)) ? String(r.severity) : 'low',
            evidence: sentiment !== 'neutral' ? evidence.slice(0, 300) : null,
            summary: String(r.summary || '').trim().slice(0, 240),
            language: String(r.language || '').slice(0, 8) || null,
        };
    });
};

/* ── backlog ────────────────────────────────────────────────────────────── */

/** Posts and comments of this event not analysed yet: newest posts first, then the most-liked comments. */
const pendingItems = async (event, limit) => {
    const v = dataVerticalOf(event);
    const done = new Set(await EventItemAnalysis.distinct('item_id', { event_id: event.id, vertical: v }));
    // Only what was posted since the event started: searches also return old posts.
    const since = event.start_date ? { published_at: { $gte: new Date(event.start_date) } } : {};
    const posts = await Content.find({ event_ids: event.id, vertical: v, ...since })
        .select('id content_id platform text published_at').sort({ published_at: -1 }).lean();
    const postTweetIds = new Set(posts.filter((p) => p.platform === 'x').map((p) => p.content_id));
    const out = [];
    for (const p of posts) {
        if (out.length >= limit) return out;
        if (!done.has(p.id) && String(p.text || '').trim()) {
            out.push({ item_type: 'post', item_id: p.id, content_id: p.id, platform: p.platform, published_at: p.published_at, text: p.text });
        }
    }
    const platformOf = new Map(posts.map((p) => [p.id, p.platform]));
    const textOf = new Map(posts.map((p) => [p.id, p.text]));
    const comments = await Comment.find({ content_id: { $in: posts.map((p) => p.id) }, vertical: v })
        .select('comment_id content_id text published_at like_count').sort({ like_count: -1 }).lean();
    for (const c of comments) {
        if (out.length >= limit) break;
        if (!done.has(c.comment_id) && !postTweetIds.has(c.comment_id) && String(c.text || '').trim()) {
            out.push({ item_type: 'comment', item_id: c.comment_id, content_id: c.content_id, platform: platformOf.get(c.content_id) || null, published_at: c.published_at, text: c.text, parent_text: textOf.get(c.content_id) || null });
        }
    }
    return out;
};

/**
 * Analyse up to `limit` pending items of an incident event. Stops at the first
 * failed model call (the host is shared; the rest waits for the next cycle).
 * Returns { analysed, failed }.
 */
const analyseEventBacklog = async (event, { limit = PER_CYCLE, onBatch = () => {} } = {}) => {
    if (event?.analysis?.mode !== 'incident') return { analysed: 0, failed: 0 };
    const v = dataVerticalOf(event);
    const items = await pendingItems(event, limit);
    let analysed = 0;
    for (let i = 0; i < items.length; i += BATCH) {
        const batch = items.slice(i, i + BATCH);
        let verdicts;
        try {
            verdicts = await readBatch(event, batch);
        } catch (err) {
            console.warn(`[EventAnalysis] "${event.name}": model call failed, ${items.length - i} items left for the next cycle:`, err.message);
            return { analysed, failed: items.length - i };
        }
        for (let j = 0; j < batch.length; j += 1) {
            if (!verdicts[j]) continue;
            const it = batch[j];
            await EventItemAnalysis.updateOne(
                { event_id: event.id, item_type: it.item_type, item_id: it.item_id, vertical: v },
                { $set: {
                    ...verdicts[j], content_id: it.content_id, platform: it.platform, published_at: it.published_at,
                    model: READ_BY, analyzed_at: new Date(), error: null, vertical: v,
                } },
                { upsert: true },
            );
            analysed += 1;
        }
        onBatch({ analysed, of: items.length });
    }
    return { analysed, failed: 0 };
};

module.exports = {
    analyseEventBacklog, readBatch, buildPrompt, hasEvidence, pendingItems, dataVerticalOf, inEventData, PER_CYCLE,
};
