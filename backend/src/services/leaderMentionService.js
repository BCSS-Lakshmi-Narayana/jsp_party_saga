/**
 * leaderMentionService
 * ─────────────────────────────────────────────────────────────────────
 * Per-MLA mention stats for the Statewide MLA Sentiment leaderboard.
 *
 * A post counts for a candidate when ANY of these appears in its text:
 *   1. their handle tagged    (@vijaysharmacg)
 *   2. their name             ("Vijay Sharma", "विजय शर्मा", roster aliases)
 *   3. their constituency     ("Kawardha", "कवर्धा", roster spellings)
 * — each post counted ONCE per candidate however many of the three it hits.
 *
 * Handles and names use the pipeline's own entity matcher
 * (politicalContextService.findMentionedEntities — same aliases, word
 * boundaries and blocked contexts the sentiment pipeline uses). A candidate's
 * OWN posts are not mentions of them and are skipped for that candidate.
 *
 * The seat's post-location basis (detected_location) is NOT used for handles
 * or names: a post tagging the CM is about the CM wherever it is located.
 */

const fs = require('fs');
const path = require('path');
const { POLITICAL_ENTITIES } = require('../config/politicalEntities');
const { findMentionedEntities } = require('./politicalContextService');
const { getAllMlas, normalizeConstituencyKey } = require('./mlaReferenceService');
const { STATE_NAME, STATE_NAME_NATIVE } = require('../config/deployment');

const readData = (...names) => {
    for (const n of names) {
        const p = path.join(__dirname, '../data', n);
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    return null;
};

/* ─── candidate ↔ roster entity ─────────────────────────────────────── */

// Roster person sitting in each seat. MPs share a seat name with the
// assembly seat ("Raigarh" LS vs AC), so MP entries are excluded.
const ROSTER_SEATS = new Set(getAllMlas().map((m) => m.key));
const ENTITY_KEY_BY_SEAT = (() => {
    const map = {};
    for (const [key, e] of Object.entries(POLITICAL_ENTITIES)) {
        if (e.type !== 'person' || !e.constituency || /^MP\b/i.test(e.role || '')) continue;
        const seat = normalizeConstituencyKey(e.constituency);
        // National leaders carry out-of-state seats (Varanasi, Raebareli).
        if (ROSTER_SEATS.has(seat) && !map[seat]) map[seat] = key;
    }
    return map;
})();

// Handles of each roster entity — to skip a candidate's own posts.
const OWN_HANDLES = (() => {
    const map = {};
    for (const [key, e] of Object.entries(POLITICAL_ENTITIES)) {
        const hs = (e.aliases || []).filter((a) => a.startsWith('@')).map((a) => a.slice(1).toLowerCase());
        if (hs.length) map[key] = new Set(hs);
    }
    return map;
})();

/* ─── constituency names in text ────────────────────────────────────── */

// Seat names that are also places elsewhere in India (or common words):
// they count only when the post also names the state.
const AMBIGUOUS_SEATS = new Set(['kota', 'patan', 'rampur', 'bilaspur', 'bijapur', 'chandrapur', 'pali',
    'sitapur', 'pratappur', 'manpur', 'bhatgaon', 'premnagar', 'khairagarh', 'sarangarh', 'durg']);

// Seat names that usually mean a whole REGION ("बस्तर" = the Bastar
// division): they count only as "<name> vidhan sabha / constituency".
const REGION_SEATS = new Set(['bastar']);
const SEAT_SUFFIXES = ['vidhan sabha', 'vidhansabha', 'constituency', 'assembly', 'segment', 'నియోజకవర్గం', 'నియోజక వర్గం', 'विधानसभा', 'विधान सभा', 'क्षेत्र'];

const WORD_CH = /[\p{L}\p{M}\p{N}]/u;
// A seat name followed by "road" is a street, not the constituency:
// Vijayawada has Eluru Road, Machilipatnam Road, Guntur Road...
const STREET_AFTER = /^\s*(road|rd|main road|రోడ్డు|రోడ్)/;
const occurs = (hay, needle) => {
    let i = hay.indexOf(needle);
    while (i >= 0) {
        const b = hay[i - 1];
        const a = hay[i + needle.length];
        if ((b === undefined || !WORD_CH.test(b)) && (a === undefined || !WORD_CH.test(a))
            && !STREET_AFTER.test(hay.slice(i + needle.length, i + needle.length + 12))) return true;
        i = hay.indexOf(needle, i + 1);
    }
    return false;
};

const SEAT_NEEDLES = (() => {
    const bySeat = {};
    const add = (seat, name) => {
        const n = String(name || '').toLowerCase().replace(/\s*\((sc|st)\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
        if (!n || (/^[a-z .'-]+$/.test(n) && n.replace(/[^a-z]/g, '').length < 4)) return;
        (bySeat[seat] = bySeat[seat] || new Set()).add(n);
    };
    for (const m of getAllMlas()) add(m.key, m.constituency);
    const aliasFile = readData('state_constituency_aliases.json', 'goa_constituency_aliases.json');
    for (const [alias, seat] of Object.entries(aliasFile?.aliases || {})) add(seat, alias);
    return Object.entries(bySeat).map(([seat, names]) => ({
        seat,
        names: REGION_SEATS.has(seat)
            ? [...names].flatMap((n) => SEAT_SUFFIXES.map((x) => `${n} ${x}`))
            : [...names],
        ambiguous: AMBIGUOUS_SEATS.has(seat),
    }));
})();

const STATE_RX = new RegExp(
    [STATE_NAME, STATE_NAME_NATIVE].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'i',
);

const seatsNamedIn = (lower, namesState) => {
    const out = [];
    for (const s of SEAT_NEEDLES) {
        if (s.ambiguous && !namesState) continue;
        if (s.names.some((n) => occurs(lower, n))) out.push(s.seat);
    }
    return out;
};

/* ─── per-post association ──────────────────────────────────────────── */

const SEAT_BY_ENTITY_KEY = Object.fromEntries(Object.entries(ENTITY_KEY_BY_SEAT).map(([s, k]) => [k, s]));

/**
 * Seats whose candidate this post mentions → Map(seat → { person, seat }).
 */
const candidatesInPost = (post) => {
    const text = [post.content?.full_text || post.content?.text || '', post.content?.translated_text || '']
        .filter(Boolean).join('\n');
    const author = String(post.posted_by?.handle || '').replace(/^@+/, '').toLowerCase();
    const hits = new Map();
    if (!text.trim()) return hits;

    for (const e of findMentionedEntities(text)) {
        const seat = SEAT_BY_ENTITY_KEY[e.key];
        if (!seat) continue;
        if (author && OWN_HANDLES[e.key]?.has(author)) continue;
        hits.set(seat, { ...(hits.get(seat) || {}), person: true });
    }
    const lower = text.toLowerCase();
    for (const seat of seatsNamedIn(lower, STATE_RX.test(text))) {
        const ek = ENTITY_KEY_BY_SEAT[seat];
        if (author && ek && OWN_HANDLES[ek]?.has(author)) continue;
        hits.set(seat, { ...(hits.get(seat) || {}), seat: true });
    }
    return hits;
};

/**
 * Stream the matched posts once and tally per seat.
 * → Map(seatKey → { total, positive, negative, neutral, high_priority, via_person, via_seat })
 */
/**
 * Tone of a post TOWARDS one leader (entity key `ek`), not the post's overall mood.
 *   • the post is aimed at this leader            → the tone at the target
 *   • aimed at someone in the leader's own camp   → same tone (an attack on the
 *     coalition government hurts its ministers; praise of YSRCP credits a YSRCP leader)
 *   • aimed at the other camp                     → neutral for this leader
 *     ("Pawan Kalyan slams YSRCP" is not negative ABOUT Pawan Kalyan)
 *   • no political target                         → the overall sentiment
 */
const ENTITY_KEY_BY_NAME = (() => {
    const m = new Map();
    for (const [k, e] of Object.entries(POLITICAL_ENTITIES)) {
        m.set(k.toLowerCase(), k);
        if (e.canonical) m.set(String(e.canonical).toLowerCase(), k);
    }
    return m;
})();
const toneTowardLeader = (analysis, ek) => {
    const a = analysis || {};
    const tKey = ENTITY_KEY_BY_NAME.get(String(a.target_entity || '').toLowerCase())
        || ENTITY_KEY_BY_NAME.get(String(a.target_entity_canonical || '').toLowerCase());
    const tone = ['positive', 'negative', 'neutral'].includes(a.target_tone) ? a.target_tone : null;
    if (!tKey || !tone) return a.sentiment;
    if (tKey === ek) return tone;
    const mine = POLITICAL_ENTITIES[ek]?.alignment;
    const theirs = POLITICAL_ENTITIES[tKey]?.alignment;
    if (mine && theirs && mine !== 'neutral' && mine === theirs) return tone;
    return 'neutral';
};

/**
 * Per-post association cache.
 *
 * Which seats a post mentions depends only on its text and author, not on the
 * date/platform/tenant window being summarised. Fetching that text is the slow
 * part (the DB round trip is long; ~13 MB for the corpus), and matching it is
 * a further few seconds of CPU on the single Node thread. So the association
 * is cached by post id, and a scan fetches full text ONLY for posts it has not
 * matched yet. After the first (warm-up) scan a refresh pulls a thin record per
 * post plus the text of whatever is new. The cache is bounded.
 *
 * Staleness: post ids never change when text is edited (the mojibake healer
 * rewrites content.text in place with updateOne, and a translation can arrive
 * after the first scan), so each entry also records a SIGNATURE of the text it
 * was matched against: the lengths of content.text / full_text /
 * translated_text plus the author handle. The thin pass computes the lengths
 * ON THE SERVER ($strLenCP), so no text is transferred to learn whether it
 * changed; a post whose signature differs is re-fetched and re-matched. Length
 * catches the realistic edits (text added later, decoded mojibake, appended
 * text). A same-length substitution is not detected, so entries still expire
 * after HITS_TTL_MS as a fallback.
 */
const HITS_CACHE_MAX = 100000;
const HITS_TTL_MS = 6 * 60 * 60 * 1000;
const hitsCache = new Map();
const TEXT_CHUNK = 500;
const TEXT_PARALLEL = 4;

// Server-side string length; non-string / missing / null counts as 0.
const strLen = (path) => ({ $strLenCP: { $cond: [{ $eq: [{ $type: path }, 'string'] }, path, ''] } });
const THIN_PROJECT = {
    'posted_by.handle': 1,
    'analysis.sentiment': 1,
    'analysis.target_entity': 1,
    'analysis.target_entity_canonical': 1,
    'analysis.target_tone': 1,
    'complaint.priority': 1,
    _tl: strLen('$content.text'),
    _fl: strLen('$content.full_text'),
    _rl: strLen('$content.translated_text'),
};
const textSignature = (post) => `${post._tl || 0}:${post._fl || 0}:${post._rl || 0}:${post.posted_by?.handle || ''}`;
const TEXT_SELECT = 'content.text content.full_text content.translated_text posted_by.handle';

const computeLeaderMentionStatsUncached = async (GrievanceModel, match) => {
    const stats = new Map();

    // 1. Thin pass: just what the tallies need plus the text signature. Small
    //    payload. An aggregation (not find) so the lengths are computed on the
    //    server; the model's tenant plugin prepends its $match to aggregates.
    const posts = await GrievanceModel.aggregate([{ $match: match }, { $project: THIN_PROJECT }]);
    const sigById = new Map();
    for (const post of posts) sigById.set(String(post._id), textSignature(post));

    // 2. Fetch text only for posts whose association we do not hold, or whose
    //    text signature changed since it was matched, or that have aged out.
    const now = Date.now();
    const missing = [];
    for (const post of posts) {
        const id = String(post._id);
        const hit = hitsCache.get(id);
        if (!hit || hit.sig !== sigById.get(id) || now - hit.at > HITS_TTL_MS) missing.push(post._id);
    }
    // A few chunks in flight at once: the cost is round-trip latency, not bytes.
    const chunks = [];
    for (let i = 0; i < missing.length; i += TEXT_CHUNK) chunks.push(missing.slice(i, i + TEXT_CHUNK));
    for (let i = 0; i < chunks.length; i += TEXT_PARALLEL) {
        const batches = await Promise.all(chunks.slice(i, i + TEXT_PARALLEL).map((ids) =>
            GrievanceModel.find({ _id: { $in: ids } }).select(TEXT_SELECT).lean()));
        for (const rows of batches) {
            for (const row of rows) {
                if (hitsCache.size >= HITS_CACHE_MAX) hitsCache.delete(hitsCache.keys().next().value);
                // Stored under the signature seen by the thin pass: if the text
                // changed again in between, the next scan sees a new signature
                // and re-matches, so this self-corrects.
                const id = String(row._id);
                hitsCache.set(id, { at: now, sig: sigById.get(id), hits: candidatesInPost(row) });
            }
        }
    }

    // 3. Tally from the cached associations.
    for (const post of posts) {
        const hits = hitsCache.get(String(post._id))?.hits;
        if (!hits || !hits.size) continue;
        const hp = ['high', 'critical'].includes(post.complaint?.priority);
        for (const [seat, via] of hits) {
            const st = stats.get(seat) || { total: 0, positive: 0, negative: 0, neutral: 0, high_priority: 0, via_person: 0, via_seat: 0 };
            const ek = ENTITY_KEY_BY_SEAT[seat];
            const sent = ek ? toneTowardLeader(post.analysis, ek) : post.analysis?.sentiment;
            st.total += 1;
            if (sent === 'positive') st.positive += 1;
            else if (sent === 'negative') st.negative += 1;
            else st.neutral += 1;
            if (hp) st.high_priority += 1;
            if (via.person) st.via_person += 1;
            if (via.seat) st.via_seat += 1;
            stats.set(seat, st);
        }
    }
    return stats;
};

/**
 * Memoised front for computeLeaderMentionStatsUncached.
 *
 * The uncached scan reads every matching post and text-matches it in-process
 * (several seconds of fetch + CPU on the single Node thread). The dashboard map
 * and the constituency leaderboard both call it per request, so a burst of
 * requests used to repeat that scan and starve every other endpoint.
 *
 *  • Coalescing: concurrent callers with the same query share ONE scan.
 *  • Stale-while-revalidate: a result older than STATS_TTL_MS is returned at
 *    once and refreshed in the background; only the first call ever waits.
 *  • The key includes the request's verticals (tenant) and the full match, so a
 *    result is never served across tenants or across filters.
 *
 * Rolling windows: a caller whose date bound is derived from "now" (for
 * example `days=365` -> new Date(Date.now() - 365d), accurate to the
 * millisecond) would get a different hash on every request and never hit the
 * memo. Such callers pass `opts.key`, a LOGICAL key naming the request (the
 * controller's own cache key: basis, days, from, to, platform, sentiment,
 * topic). With it the key is  tenant | logical key | hash(match with every Date
 * masked), so:
 *   - the rolling bound no longer changes the key (the point of the fix);
 *   - date semantics are untouched: nothing is rounded, and every refresh
 *     scans with the CURRENT caller's exact match, so the window moves forward;
 *   - the rest of the match is still hashed, so a filter later added to the
 *     match without updating the logical key still gets its own entry;
 *   - the tenant prefix is unchanged.
 * Without `opts.key` the key is exactly what it was before.
 *
 * Freshness: a served result can be up to STATS_TTL_MS (5 min) old, plus the
 * duration of the background rescan, and its window boundary is where it was
 * when that scan started. For a 365-day window that is immaterial; for a very
 * short window (`days=1`) the boundary can lag by up to about 5 minutes.
 */
const crypto = require('crypto');
const { currentVerticals } = require('../config/verticals');
const STATS_TTL_MS = Number(process.env.LEADER_STATS_TTL_MS || 5 * 60 * 1000);
const STATS_MAX_AGE_MS = Number(process.env.LEADER_STATS_MAX_AGE_MS || 60 * 60 * 1000);
// Soft cap. Entries whose scan is still running are never evicted, so the map
// can briefly exceed it when many distinct keys are in flight at once.
const STATS_MAX_ENTRIES = 40;
const statsMemo = new Map();

// Least-recently-used eviction. Map iteration order is insertion order and a
// hit re-inserts its key at the end, so the front of the map is the coldest
// entry. An in-flight entry (`building`) is skipped: evicting it would let a
// second caller for the same key start a duplicate scan, and when the orphaned
// scan finished or failed it would act on an entry the map no longer holds.
const evictStatsMemo = (keep) => {
    if (statsMemo.size <= STATS_MAX_ENTRIES) return;
    for (const [k, v] of statsMemo) {
        if (statsMemo.size <= STATS_MAX_ENTRIES) break;
        if (v !== keep && !v.building) statsMemo.delete(k);
    }
};

const statsKey = (match, logicalKey) => {
    const v = currentVerticals();
    const tenant = v ? v.join('+') : '';
    if (logicalKey == null) {
        const body = JSON.stringify(match, (_k, val) => (val instanceof RegExp ? `re:${val}` : val));
        return `${tenant}|${crypto.createHash('sha1').update(body).digest('hex')}`;
    }
    // JSON.stringify applies Date.toJSON before the replacer sees the value, so
    // read the original through `this`.
    const body = JSON.stringify(match, function maskDates(k, val) {
        const raw = this[k];
        if (raw instanceof Date) return '<date>';
        return raw instanceof RegExp ? `re:${raw}` : val;
    });
    return `${tenant}|k:${String(logicalKey)}|${crypto.createHash('sha1').update(body).digest('hex')}`;
};

const computeLeaderMentionStats = async (GrievanceModel, match, opts = {}) => {
    const key = statsKey(match, opts && opts.key);
    let e = statsMemo.get(key);
    const age = e && e.stats ? Date.now() - e.at : Infinity;
    if (e) {
        // Mark as most recently used. Same entry object, so any scan already
        // running for it (and its `statsMemo.get(key) === e` check) is unaffected.
        statsMemo.delete(key);
        statsMemo.set(key, e);
    } else {
        e = { at: 0, stats: null, building: null };
        statsMemo.set(key, e);
    }
    if (age >= STATS_TTL_MS && !e.building) {
        e.building = computeLeaderMentionStatsUncached(GrievanceModel, match)
            .then((stats) => { e.stats = stats; e.at = Date.now(); return stats; })
            .catch((err) => {
                console.error('[leaderMention] stats scan failed:', err.message);
                // Drop the failed entry, but only if the map still holds THIS
                // entry: an older scan failing late must not delete a newer
                // entry that now owns the same key.
                if (!e.stats && statsMemo.get(key) === e) statsMemo.delete(key);
                return e.stats;
            })
            .finally(() => { e.building = null; });
    }
    // After the scan is registered (a new entry is `building`), so the entry we
    // are about to serve is never the one evicted.
    evictStatsMemo(e);
    // Fresh or acceptably stale: answer now. Otherwise wait for the scan.
    if (e.stats && age < STATS_MAX_AGE_MS) return e.stats;
    const result = await e.building;
    if (!result) throw new Error('leader mention stats unavailable');
    return result;
};

/* ─── evidence index (for the candidate's detail page) ─────────────── */

// seat → ids of the posts that evidence that candidate, built over ALL active
// scored posts (no date bound) so each caller adds its own window on top.
// Same association as the leaderboard, so the detail page shows exactly the
// posts behind the leaderboard's count. Rebuilt at most every 90 s.
const EVIDENCE_TTL_MS = 5 * 60 * 1000;
const evidence = {
    grievance: { at: 0, map: null, building: null },
    alert: { at: 0, map: null, building: null },
    article: { at: 0, map: null, building: null },
};

/**
 * Stale-while-revalidate. Building an index reads every post over the network
 * (minutes against the remote DB), and the CM brief needs all three, so a
 * blocking rebuild every 90 s made the brief hang. An expired index is served
 * at once and rebuilt in the background; only the very first call waits.
 */
const cached = async (slot, build) => {
    const e = evidence[slot];
    const fresh = e.map && Date.now() - e.at < EVIDENCE_TTL_MS;
    if (!fresh && !e.building) {
        e.building = build()
            .then((map) => { e.map = map; e.at = Date.now(); return map; })
            .catch((err) => { console.error(`[leaderMention] ${slot} index build failed:`, err.message); return e.map; })
            .finally(() => { e.building = null; });
    }
    return e.map || e.building;
};

/** Build all three indexes once at startup so the first brief does not wait. */
const warmEvidenceIndexes = () => Promise.all([
    cached('grievance', buildGrievanceIndex), cached('alert', buildAlertIndex), cached('article', buildArticleIndex),
]).catch(() => {});

/**
 * `leader_scope_exclude: [seatKey]` on a record is a reviewer's verdict that
 * the text match is spurious (another Kalyan, another state's Deputy CM) — the
 * record then drops out of that leader's scope on EVERY page at once.
 */
const excluded = (doc, seat) => Array.isArray(doc?.leader_scope_exclude) && doc.leader_scope_exclude.includes(seat);

const addHit = (map, seat, id) => {
    if (!map.has(seat)) map.set(seat, []);
    map.get(seat).push(id);
};

const buildGrievanceIndex = async () => {
    const Grievance = require('../models/Grievance');
    const { grievanceGate, applyGate } = require('../config/displayGate');
    const map = new Map();
    const cursor = Grievance.find(applyGate({ is_active: true }, grievanceGate()))
        .select('_id content.text content.full_text content.translated_text posted_by.handle leader_scope_exclude')
        .lean()
        .batchSize(1000)
        .cursor();
    for await (const post of cursor) {
        for (const seat of candidatesInPost(post).keys()) if (!excluded(post, seat)) addHit(map, seat, post._id);
    }
    return map;
};

const buildAlertIndex = async () => {
    const Alert = require('../models/Alert');
    const Content = require('../models/Content');
    const { alertGate, applyGate } = require('../config/displayGate');
    const alerts = await Alert.find(applyGate({}, await alertGate()))
        .select('id content_id author_handle leader_scope_exclude')
        .lean();
    const contentIds = [...new Set(alerts.map((a) => a.content_id).filter(Boolean))];
    const texts = new Map();
    for (let i = 0; i < contentIds.length; i += 1000) {
        const rows = await Content.find({ id: { $in: contentIds.slice(i, i + 1000) } })
            .select('id text translated_text')
            .lean();
        for (const r of rows) texts.set(r.id, r);
    }
    const map = new Map();
    for (const a of alerts) {
        const c = texts.get(a.content_id);
        if (!c) continue;
        const post = { content: { text: c.text, translated_text: c.translated_text }, posted_by: { handle: a.author_handle } };
        for (const seat of candidatesInPost(post).keys()) if (!excluded(a, seat)) addHit(map, seat, a.id);
    }
    return map;
};

/**
 * Web articles, matched on headline + summary (both languages) with the SAME
 * matcher as posts — so "articles about the CM" on the brief and on the Web
 * Articles page are one set, not two definitions that drift.
 */
const buildArticleIndex = async () => {
    const NewsArticle = require('../models/NewsArticle');
    const map = new Map();
    const cursor = NewsArticle.find({})
        .select('_id title title_english summary summary_english leader_scope_exclude')
        .lean()
        .batchSize(1000)
        .cursor();
    for await (const a of cursor) {
        const text = [a.title, a.title_english, a.summary, a.summary_english].filter(Boolean).join(' | ');
        for (const seat of candidatesInPost({ content: { text } }).keys()) if (!excluded(a, seat)) addHit(map, seat, a._id);
    }
    return map;
};

/** Grievance `_id`s evidencing the candidate of `constituency`. */
const getGrievanceEvidenceIds = async (constituency) =>
    (await cached('grievance', buildGrievanceIndex)).get(normalizeConstituencyKey(constituency)) || [];

/** Alert `id`s evidencing the candidate of `constituency`. */
const getAlertEvidenceIds = async (constituency) =>
    (await cached('alert', buildAlertIndex)).get(normalizeConstituencyKey(constituency)) || [];

/** NewsArticle `_id`s evidencing the candidate of `constituency`. */
const getArticleEvidenceIds = async (constituency) =>
    (await cached('article', buildArticleIndex)).get(normalizeConstituencyKey(constituency)) || [];

/**
 * Seed the per-post match cache after startup so the first dashboard load
 * after a restart pays only for the fetch, not the matching. Runs through the
 * memoised entry point, so it also primes that cache for context-free callers.
 * Best-effort: failures are logged and never block startup.
 */
const warmLeaderStats = async () => {
    try {
        const Grievance = require('../models/Grievance');
        const { grievanceGate, applyGate } = require('../config/displayGate');
        await computeLeaderMentionStats(Grievance, applyGate({ is_active: true }, grievanceGate()));
        console.log(`[leaderMention] stats warm-up complete (${hitsCache.size} posts matched)`);
    } catch (err) {
        console.warn('[leaderMention] stats warm-up failed (non-fatal):', err.message);
    }
};

module.exports = { warmLeaderStats, computeLeaderMentionStats, candidatesInPost, getGrievanceEvidenceIds, getAlertEvidenceIds, getArticleEvidenceIds, warmEvidenceIndexes, toneTowardLeader, ENTITY_KEY_BY_SEAT };
