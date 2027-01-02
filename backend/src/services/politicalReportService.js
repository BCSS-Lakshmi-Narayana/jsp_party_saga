/**
 * politicalReportService — data for the two client reports.
 *
 *   type = 'executive'   Executive Brief (2–3 pages): verdict, scorecard against
 *                        the previous period, developments, timeline, narratives,
 *                        who is driving it, geography, risks, actions.
 *   type = 'politician'  Politician Sentiment Report (4–6 pages) for ONE leader:
 *                        sentiment verdict and scorecard with peer average,
 *                        trend and triggers, drivers, emotion, voice groups,
 *                        geography / platform / language, peer benchmark, top
 *                        posts, risks and opportunities, recommendations.
 *
 * ── SAME POSTS AS THE DASHBOARD ──────────────────────────────────────
 * Posts are the vertical's grievances, selected by publication date, and a
 * leader focus is the same "names this leader" test the brief uses
 * (resolved entities; text + handle for a vertical whose entities never
 * resolve). The previous period is the same length, immediately before.
 *
 * ── STANCE ───────────────────────────────────────────────────────────
 * The stored stance is relative to the GOVERNMENT. For a government-side
 * leader that is the stance toward them; for an opposition leader it is
 * inverted (an attack on them is pro-government but negative for them).
 * Sentiment figures use PUBLIC voices only — our own, party, official,
 * opposition-party and media accounts publish; they are not opinion.
 *
 * ── NOTHING THAT CANNOT BE MEASURED ──────────────────────────────────
 * Reach (views on ~13% of posts), follower counts (~2%) and bot detection
 * (not collected) are never reported. Anything below its floor is omitted
 * rather than printed as a thin "finding"; the templates hide empty blocks.
 */
const mongoose = require('mongoose');
const { scopedCollection } = require('../utils/verticalScope');
const { profileFor, ourPartyFor } = require('../config/verticalProfiles');
const mhMatch = require('../utils/mhLeaderMatch');
const politicalData = require('../config/politicalData');
const { classifyVoice } = require('../controllers/cmDashboardController');
const { POLITICAL_ENTITIES } = require('../config/politicalEntities');
const AGENDA_THEMES = require('../config/agendaThemes');
const { stateDistrictMap, districtAcMap } = require('../utils/geoPaths');
const NEWS_WATCH = require('../config/newsWatch');

/*
 * Extra names for matching HEADLINES only. Telugu papers write "పవన్ కళ్యాణ్",
 * "డిప్యూటీ సీఎం పవన్" and "జనసేనాని", Hindi wires "पवन कल्याण"; none of these
 * is in the entity aliases, so headlines naming the leader would be missed.
 * Bare "పవన్" / "డిప్యూటీ సీఎం" stay out: Pawan is a common name and Andhra
 * Pradesh has had other Deputy CMs. Keyed by the roster name.
 */
const HEADLINE_ALIASES = {
    'Konidela Pawan Kalyan': ['పవన్ కళ్యాణ్', 'పవన్ కల్యాణ్', 'పవన్‌ కళ్యాణ్', 'పవన్‌కళ్యాణ్', 'డిప్యూటీ సీఎం పవన్', 'ఉపముఖ్యమంత్రి పవన్', 'జనసేనాని',
        'deputy cm pawan', 'dcm pawan', 'पवन कल्याण', 'उपमुख्यमंत्री पवन'],
    'Pawan Kalyan': ['పవన్ కళ్యాణ్', 'పవన్ కల్యాణ్', 'పవన్‌ కళ్యాణ్', 'పవన్‌కళ్యాణ్', 'డిప్యూటీ సీఎం పవన్', 'ఉపముఖ్యమంత్రి పవన్', 'జనసేనాని',
        'deputy cm pawan', 'dcm pawan', 'पवन कल्याण', 'उपमुख्यमंत्री पवन'],
    'Nadendla Manohar': ['నాదెండ్ల మనోహర్', 'మంత్రి నాదెండ్ల', 'नादेंडला मनोहर'],
};
const { ALL_LEADERS, nameKey } = politicalData;

/* ── basics ───────────────────────────────────────────────────────────── */
const IST_MS = 5.5 * 3600 * 1000;
const istDay = (d) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
const num = (v) => Number(v) || 0;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const change = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const engagementOf = (e) => num(e?.likes) + num(e?.retweets) + num(e?.replies) + num(e?.quotes);
const textOf = (d) => String(d.content?.text || '').replace(/\s+/g, ' ').trim();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const humanDay = (iso) => { const x = new Date(`${iso}T00:00:00Z`); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const PRO = new Set(['pro_target', 'pro_target_indirect']);
const ANTI = new Set(['anti_target', 'anti_target_indirect']);
/** Government-relative side of a post. */
const govSide = (d) => {
    const s = d.analysis?.political_stance;
    if (PRO.has(s)) return 'pro';
    if (ANTI.has(s)) return 'anti';
    if (s === 'neutral') return 'neutral';
    return 'unrelated';
};
/** Net score over items that took a side: −100..+100, null with none. */
const net = (pro, anti) => (pro + anti ? Math.round(((pro - anti) / (pro + anti)) * 100) : null);

const PLATFORM = { x: 'X', twitter: 'X', facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', telegram: 'Telegram' };
const platformName = (p) => PLATFORM[String(p || '').toLowerCase()] || (p ? String(p) : 'Other');

/* The department that would answer criticism on each topic (suggested owner). */
const TOPIC_OWNER = {
    Education: 'School Education department',
    'Pensions & Welfare': 'Finance and Social Welfare departments',
    'Agriculture & Farmers': 'Agriculture department',
    Corruption: 'Department concerned, with Vigilance',
    'Law & Order': 'Home department and Police',
    'Health Services': 'Health department',
    'Employment & Jobs': 'General Administration department',
    Electricity: 'Energy department',
    'Roads & Transport': 'Public Works department',
    'Housing & Land': 'Revenue department',
    'Sanitation & Waste': 'Urban Administration department',
    'Governance & Administration': 'Deputy CM\'s Office',
    'Elections & Politics': 'Party organisation and media team',
};

/* Floors: below these a finding is not printed. */
const FLOOR = { topic: 8, sided: 5, district: 10, hashtag: 5, day: 5 };

/* ── voice: who is speaking ───────────────────────────────────────────── */
/*
 * Name tests for accounts the registry does not know. Latin terms use word
 * boundaries; Devanagari ones cannot (JS `\b` is ASCII-only), so they are
 * matched as plain substrings.
 */
const OFFICIAL_NAME_RX = /ప్రభుత్వం|పోలీస్|సమాచార|శాఖ|జిల్లా కలెక్టర్|కార్పొరేషన్|\b(cmo|dycmo|deputy cmo|i&pr|ipr|apdpr|dpr|collector|collectorate|government|govt|police|public relations|ministry|department|municipal|corporation|district|district administration|apsrtc|ttd)\b|सरकार|पुलिस|जनसंपर्क|विभाग|जिला प्रशासन|कलेक्टर/i;
// Client = JSP, a partner in the NDA coalition government of Andhra Pradesh with TDP and BJP.
// Only JSP is the client's own voice; TDP / BJP / NDA accounts are coalition
// partners and share the informational ('news') bucket, the same rule voiceOf
// applies to rostered side:'ally' leaders. Opposition = YSRCP, INC and the minor parties.
// "YSR Congress" is tested before INC so it is never read as Congress.
const OUR_PARTY_RX = /\b(jana ?sena|janasena party|jsp|janasainik\w*)\b|జనసేన|జనసైనిక|जनसेना/i;
const ALLY_PARTY_RX = /\b(tdp|telugu desam|bjp|bharatiya janata|bharatiya janta|nda|kootami)\b|టీడీపీ|తెలుగుదేశం|తెలుగు దేశం|బీజేపీ|భాజపా|కూటమి|टीडीपी|भाजपा|भारतीय जनता/i;
const OPP_PARTY_RX = /\b(ysrcp|ysrc|ycp|ysr congress|yuvajana sramika|congress|inc|apcc|cpi|cpm|cpi\(m\)|bsp)\b|వైఎస్సార్|వైసీపీ|వైఎస్ఆర్|కాంగ్రెస్|ఏపీసీసీ|वाईएसआर|कांग्रेस|कॉंग्रेस/i;
const MEDIA_NAME_RX = /\b(ani|pti|ians|uni|nationpress|mirror|news|times|tv|channel|live|samachar|khabar|media|online|express|post|today|bulletin|studio|pamphlet|patrika|bhaskar|dainik|reporter|journal|digital|24x7|24\s?7)\b|24\s?[x×]\s?7|न्यूज़|न्यूज|समाचार|खबर|ख़बर|टीवी|पत्रिका|भास्कर/i;
const ROSTER = ALL_LEADERS.map((l) => ({
    ...l,
    keys: new Set([l.name, l.shortName, ...(l.aliases || [])].filter(Boolean).map(nameKey).filter((k) => k.length > 3)),
}));
/*
 * National leaders who post into state conversation but are not in the state
 * roster. Without this a Union Minister's page reads as "public" (seen on the
 * 18 Nov CM brief: Dharmendra Pradhan listed as a public amplifier).
 */
const NATIONAL_LEADERS = new Map([
    // BJP / NDA national leadership — coalition partners of the client, so
    // 'news' (informational), never the client's own voice.
    ...['Narendra Modi', 'Amit Shah', 'Dharmendra Pradhan', 'Shivraj Singh Chouhan', 'J P Nadda', 'JP Nadda', 'Rajnath Singh',
        'Nitin Gadkari', 'Nirmala Sitharaman', 'Piyush Goyal', 'Ashwini Vaishnaw', 'Jyotiraditya Scindia', 'Bhupender Yadav',
        'Kiren Rijiju', 'G Kishan Reddy', 'Mansukh Mandaviya', 'Hardeep Singh Puri', 'Nitin Nabin', 'BL Santhosh', 'B L Santhosh',
        'Ram Mohan Naidu', 'Kinjarapu Ram Mohan Naidu', 'Pemmasani Chandrasekhar', 'Bhupathiraju Srinivasa Varma']
        .map((n) => [nameKey(n), 'news']),
    // Congress national leadership and other opposition figures.
    ...['Rahul Gandhi', 'Sonia Gandhi', 'Mallikarjun Kharge', 'Priyanka Gandhi Vadra', 'Priyanka Gandhi', 'KC Venugopal',
        'K C Venugopal', 'Jairam Ramesh', 'Pawan Khera', 'Revanth Reddy', 'Arvind Kejriwal']
        .map((n) => [nameKey(n), 'opposition']),
]);
/*
 * Leaders' accounts with Telugu (or Hindi) display names. nameKey keeps Latin
 * letters only, so "పవన్ కళ్యాణ్" keyed to "" and the leader's posts were
 * counted as public. Full names only: bare "పవన్" / "జగన్" / "రెడ్డి" are
 * common given names.
 */
const HINDI_LEADER_VOICE = [
    [/వైఎస్\.? ?జగన్|జగన్ మోహన్ రెడ్డి|వైఎస్ షర్మిల|పెద్దిరెడ్డి రామచంద్రారెడ్డి|బొత్స సత్యనారాయణ|అంబటి రాంబాబు|సజ్జల రామకృష్ణారెడ్డి|जगन मोहन रेड्डी/, 'opposition'],
    [/పవన్ కళ్యాణ్|పవన్ కల్యాణ్|నాదెండ్ల మనోహర్|కందుల దుర్గేష్|నాగబాబు|पवन कल्याण/, 'owned'],
    // Coalition partners (TDP, BJP): informational, not the client's own voice.
    [/చంద్రబాబు నాయుడు|నారా చంద్రబాబు|నారా లోకేష్|పురందేశ్వరి|चंद्रबाबू नायडू/, 'news'],
];
const KEY_TO_LEADER = new Map();
for (const l of ROSTER) for (const k of l.keys) if (!KEY_TO_LEADER.has(k)) KEY_TO_LEADER.set(k, l);
const rosterByKey = (name) => {
    const k = nameKey(name);
    return (k && KEY_TO_LEADER.get(k)) || null;
};

/**
 * owned | opposition | news | organic.
 *
 * The brief's registry check first; then what it misses — a Facebook page has a
 * numeric handle and a display name ("Deputy CMO Andhra Pradesh"), and a minister's page
 * is named after the minister, not after a registered handle.
 */
const voiceOf = (d, vProfile) => {
    const handle = d.posted_by?.handle; const name = d.posted_by?.display_name || '';
    let v = classifyVoice(handle, name);
    if (vProfile && v === 'organic') v = mhMatch.voiceOf(handle) || 'organic';
    if (v !== 'organic') return v;
    const leader = rosterByKey(name) || rosterByKey(handle);
    // Coalition partners (side 'ally': TDP, BJP) are neither the client's own
    // voice nor public opinion; they share the informational bucket.
    if (leader) return leader.side === 'opposition' ? 'opposition' : leader.side === 'ally' ? 'news' : 'owned';
    const nat = NATIONAL_LEADERS.get(nameKey(name)) || NATIONAL_LEADERS.get(nameKey(handle));
    if (nat) return nat;
    const hindi = HINDI_LEADER_VOICE.find(([rx]) => rx.test(name));
    if (hindi) return hindi[1];
    if (OFFICIAL_NAME_RX.test(name)) return 'owned';
    if (OUR_PARTY_RX.test(name)) return 'owned';
    if (OPP_PARTY_RX.test(name)) return 'opposition';
    if (ALLY_PARTY_RX.test(name)) return 'news';
    if (MEDIA_NAME_RX.test(name) || MEDIA_NAME_RX.test(String(handle || ''))) return 'news';
    return 'organic';
};
const VOICE_LABEL = { owned: 'Party / official', opposition: 'Opposition', news: 'Media', organic: 'Public' };

/** One row per real account: Facebook pages have numeric handles, so a name keys them. */
const accountKey = (d) => {
    const h = String(d.posted_by?.handle || '').replace(/^@+/, '');
    const name = d.posted_by?.display_name || '';
    return nameKey(name) || nameKey(h) || h.toLowerCase();
};
/*
 * A handle is only printed when it is one: Facebook page ids are numeric and
 * YouTube channel ids look like "UC" + 22 characters — neither means anything
 * to a reader, so the account's name stands in.
 */
const isOpaqueId = (h) => /^\d{6,}$/.test(h) || /^UC[\w-]{20,}$/.test(h);
const accountLabel = (d) => {
    const h = String(d.posted_by?.handle || '').replace(/^@+/, '');
    const name = String(d.posted_by?.display_name || '').trim();
    const opaque = isOpaqueId(h);
    return {
        name: name || (opaque ? 'Unnamed account' : `@${h}`),
        handle: opaque || !h || /\s/.test(h) ? null : `@${h}`,
    };
};
/** Rows the collectors could not attribute to an account. */
const isUnattributed = (d) => /^(unknown|anonymous|n\/?a|null|undefined)?$/i
    .test(String(d.posted_by?.handle || '').replace(/^@+/, '').trim())
    && /^(unknown|anonymous)?$/i.test(String(d.posted_by?.display_name || '').trim());

/* ── emotion and language ─────────────────────────────────────────────── */
const EMOTION_GROUPS = [
    { key: 'pride', label: 'Trust / pride', from: ['pride', 'joy'] },
    { key: 'hope', label: 'Hope', from: ['hope'] },
    { key: 'anger', label: 'Anger / frustration', from: ['anger', 'frustration'] },
    { key: 'concern', label: 'Fear / concern', from: ['fear', 'concern', 'sadness'] },
    { key: 'sarcasm', label: 'Sarcasm / mockery', from: ['sarcasm'] },
];
const emotionGroupOf = (d) => {
    const e = String(d.analysis?.emotion || '').toLowerCase();
    if (d.analysis?.sarcasm_detected) return 'sarcasm';
    const g = EMOTION_GROUPS.find((x) => x.from.includes(e));
    return g ? g.key : null;
};
const languageOf = (d) => {
    const l = String(d.analysis?.language_detected || '').toLowerCase();
    if (!l) return null;
    if (l.includes('telugu') || l.includes('tenglish')) {
        const tLatin = l.includes('latin') || l.includes('roman') || l.includes('tenglish') || l.includes('english');
        return tLatin ? 'Telugu–English mixed / romanised Telugu' : 'Telugu';
    }
    if (l.includes('kannada')) return 'Kannada';
    if (l.includes('odia') || l.includes('oriya')) return 'Odia';
    if (l.includes('tamil')) return 'Tamil';
    if (l.includes('chhattisgarhi')) return 'Chhattisgarhi';
    const hindi = l.includes('hindi') || l.includes('devanagari');
    const latin = l.includes('latin') || l.includes('english') || l.includes('hinglish');
    if (l.includes('hinglish') || (hindi && latin)) return 'Hindi–English mixed';
    if (hindi) return 'Hindi';
    if (l.includes('english')) return 'English';
    if (latin) return 'Roman script (English / Hinglish)';
    return null;
};

// \p{M}: Hindi vowel signs are marks, not letters — without them #मोदी_की_गारंटी was read as #मो.
const HASHTAG_RX = /#[\p{L}\p{M}\p{N}_]{3,}/gu;

const CRITICAL_INTENTS = new Set(['threat', 'threat_incitement', 'hate_speech_threat', 'hate_speech_threat_extremist',
    'communal_violence', 'sexual_violence', 'violence', 'incitement', 'doxxing']);
const HIGH_INTENTS = new Set(['hate_speech', 'communal_content', 'abusive', 'harassment', 'misinformation', 'extremist']);
const INTENT_LABEL = {
    threat: 'threats', threat_incitement: 'incitement', hate_speech_threat: 'hate speech with threats',
    hate_speech_threat_extremist: 'extremist threats', communal_violence: 'communal violence',
    sexual_violence: 'sexual violence', violence: 'violence', incitement: 'incitement', doxxing: 'doxxing',
    hate_speech: 'hate speech', communal_content: 'communal content', abusive: 'abusive language',
    harassment: 'harassment', misinformation: 'misinformation', extremist: 'extremist content',
};
const intentOf = (d) => String(d.analysis?.intent || '').toLowerCase();

/* ── window ───────────────────────────────────────────────────────────── */
const parseDay = (v, endOfDay = false) => {
    if (!v) return null;
    // Report days are India days: 00:00–23:59 IST, not UTC.
    const d = new Date(`${String(v).slice(0, 10)}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d;
};

/* ═══════════════════════════════════════════════════════════════════════ */

const buildPoliticalReport = async ({ type = 'executive', from: qFrom, to: qTo, leader: leaderName, asOf: qAsOf }) => {
    const db = mongoose.connection.db;
    /* Data as of this moment: rows collected later (even if dated inside the
     * window) are left out, so the report can be re-checked to the post. */
    // A fixed cut-off (optional) makes a report reproducible while collection is still running.
    const asOf = qAsOf && !Number.isNaN(new Date(qAsOf).getTime()) && new Date(qAsOf) < new Date() ? new Date(qAsOf) : new Date();
    const collectedBy = { $or: [{ created_at: { $lte: asOf } }, { created_at: { $exists: false } }] };
    const vProfile = profileFor();
    const OURS = ourPartyFor();
    const stateName = vProfile?.state || OURS?.state || '';

    let from = parseDay(qFrom); let to = parseDay(qTo, true);
    if (!from || !to || to <= from) { to = new Date(); from = new Date(to.getTime() - 30 * 86400000); }
    const spanMs = to.getTime() - from.getTime();
    const days = Math.max(1, Math.round(spanMs / 86400000));
    const prevFrom = new Date(from.getTime() - spanMs);

    if (type === 'politician' && !leaderName) {
        const err = new Error('Pick a leader for the Politician Sentiment Report.'); err.status = 400; throw err;
    }

    /*
     * Two reads, not one: the previous period is only ever compared on ratios
     * and counts, so it skips the post text — the bulk of the transfer from a
     * remote database (≈20k posts with text took ~20 s; without, a fraction).
     */
    const LIGHT = {
        post_date: 1, platform: 1, engagement: 1,
        'posted_by.handle': 1, 'posted_by.display_name': 1,
        'analysis.topic': 1, 'analysis.political_stance': 1, 'analysis.mentioned_entities': 1,
        'detected_location.district': 1, 'detected_location.constituency': 1,
    };
    const [curPosts, prevPosts, articles, keywordCount, sourceCount] = await Promise.all([
        scopedCollection(db, 'grievances').find(
            { post_date: { $gte: from, $lte: to }, is_active: { $ne: false }, ...collectedBy },
            { projection: {
                ...LIGHT, tweet_url: 1, 'content.text': 1,
                'analysis.emotion': 1, 'analysis.sarcasm_detected': 1, 'analysis.language_detected': 1,
                'analysis.intent': 1, 'analysis.confidence': 1,
            } },
        ).toArray(),
        scopedCollection(db, 'grievances').find(
            { post_date: { $gte: prevFrom, $lt: from }, is_active: { $ne: false }, ...collectedBy },
            { projection: LIGHT },
        ).toArray(),
        scopedCollection(db, 'newsarticles').find(
            { published_date: { $gte: from, $lte: to }, ...collectedBy },
            { projection: { published_date: 1, political_stance: 1, source_name: 1, source_type: 1, title: 1, title_english: 1 } },
        ).toArray(),
        scopedCollection(db, 'keywords').countDocuments({ is_active: { $ne: false } }).catch(() => null),
        scopedCollection(db, 'sources').countDocuments({ is_active: { $ne: false } }).catch(() => null),
    ]);

    /* Goodwill trend: the period before the previous one, and the headlines of
     * both earlier periods. Ratios only, so no post text is read. */
    const prev2From = new Date(prevFrom.getTime() - spanMs);
    const [prev2Posts, olderArticles] = leaderName ? await Promise.all([
        scopedCollection(db, 'grievances').find(
            { post_date: { $gte: prev2From, $lt: prevFrom }, is_active: { $ne: false }, ...collectedBy },
            { projection: LIGHT },
        ).toArray(),
        scopedCollection(db, 'newsarticles').find(
            { published_date: { $gte: prev2From, $lt: from }, ...collectedBy },
            { projection: { published_date: 1, political_stance: 1, title: 1, title_english: 1 } },
        ).toArray(),
    ]) : [[], []];

    /* entity names, the brief's way */
    const entityNames = (d) => {
        const ents = d.analysis?.mentioned_entities;
        if (!Array.isArray(ents)) return [];
        return ents.map((e) => (typeof e === 'string' ? e : (e?.name || e?.canonical || e?.id))).filter(Boolean).map(String);
    };
    const namedIn = (d) => (vProfile ? mhMatch.leadersIn(d).map((l) => l.name) : entityNames(d));

    for (const d of [...curPosts, ...prevPosts, ...prev2Posts]) {
        d._voice = voiceOf(d, vProfile);
        d._side = govSide(d);
        d._eng = engagementOf(d.engagement);
        d._day = istDay(d.post_date);
        d._names = namedIn(d);
        d._keys = new Set(d._names.map(nameKey));
        // Roster leaders this post names, resolved once (share of voice, peers).
        d._leaders = new Set();
        for (const k of d._keys) { const l = KEY_TO_LEADER.get(k); if (l) d._leaders.add(l.name); }
    }
    const curAll = curPosts;
    const prevAll = prevPosts;

    /*
     * Were the two periods collected at a comparable volume?
     *
     * Collection rate has swung several-fold between weeks (sources added and
     * removed, providers down), so "mentions −73%" can be our collectors, not
     * the public. Volume changes are only printed when the whole collection is
     * within 1.5× between periods; ratios (net sentiment, shares) always are.
     */
    const collectionRatio = prevAll.length ? curAll.length / prevAll.length : null;
    const comparable = collectionRatio !== null && collectionRatio >= 1 / 1.5 && collectionRatio <= 1.5;

    /* ── subject (leader focus) ─────────────────────────────────────── */
    const subject = leaderName ? (() => {
        const r = rosterByKey(leaderName);
        const keys = new Set([nameKey(leaderName), ...(r ? [...r.keys] : [])]);
        const opp = r ? r.side === 'opposition' : false;
        return {
            name: r?.name || leaderName,
            role: r?.role ? String(r.role).split(/[;(]/)[0].trim() : null,
            party: r?.party || null,
            constituency: r?.constituency || null,
            district: r?.district || null,
            side: opp ? 'opposition' : 'ours',
            keys,
            aliases: (() => {
                const ent = Object.values(POLITICAL_ENTITIES || {}).find((e) => nameKey(e.canonical) === nameKey(r?.name || leaderName));
                return [r?.name || leaderName, ...(r?.aliases || []), ...(ent?.aliases || []), ...(HEADLINE_ALIASES[r?.name || leaderName] || [])]
                    .map((a) => String(a || '').toLowerCase().trim())
                    .filter((a) => a.length >= 5 && !/^[@#]/.test(a));
            })(),
            match: vProfile
                ? (d) => mhMatch.namesLeader(d, leaderName)
                : (d) => [...keys].some((k) => d._keys.has(k)),
        };
    })() : null;

    /** Side as it applies to the subject (inverted for an opposition leader). */
    const sideFor = (d, who = subject) => {
        if (!who || who.side !== 'opposition') return d._side;
        if (d._side === 'pro') return 'anti';
        if (d._side === 'anti') return 'pro';
        return d._side;
    };

    const cur = subject ? curAll.filter(subject.match) : curAll;
    const prev = subject ? prevAll.filter(subject.match) : prevAll;
    const pub = (list) => list.filter((d) => d._voice === 'organic');
    const curPub = pub(cur); const prevPub = pub(prev);

    /* ── tallies ─────────────────────────────────────────────────────── */
    const tally = (list, who = subject) => {
        const t = { n: list.length, pro: 0, anti: 0, neutral: 0, unrelated: 0, eng: 0 };
        for (const d of list) { t[sideFor(d, who)] += 1; t.eng += d._eng; }
        t.sided = t.pro + t.anti;
        t.net = net(t.pro, t.anti);
        t.neg_share = t.sided ? pct(t.anti, t.sided) : null;
        const scored = t.pro + t.anti + t.neutral;
        t.pos_pct = pct(t.pro, scored); t.neu_pct = pct(t.neutral, scored); t.neg_pct = pct(t.anti, scored);
        return t;
    };
    const T = { all: tally(cur), prevAll: tally(prev), pub: tally(curPub), prevPub: tally(prevPub) };
    const accountsIn = (list) => new Set(list.map(accountKey)).size;

    /* ── daily series ─────────────────────────────────────────────────── */
    const dayList = [];
    for (let t = new Date(from); t <= to; t = new Date(t.getTime() + 86400000)) dayList.push(istDay(t));
    const uniqDays = [...new Set(dayList)];
    const byDay = new Map(uniqDays.map((k) => [k, []]));
    for (const d of cur) if (byDay.has(d._day)) byDay.get(d._day).push(d);
    const daily = uniqDays.map((k) => {
        const list = byDay.get(k) || [];
        const p = tally(pub(list));
        const sides = tally(list);
        return { day: k, n: list.length, pro: sides.pro, anti: sides.anti, other: sides.neutral + sides.unrelated,
            pub_net: p.sided >= FLOOR.day ? p.net : null };
    });
    const avgPerDay = cur.length / Math.max(1, uniqDays.length);
    const topPostOf = (list) => [...list].sort((a, b) => b._eng - a._eng)[0] || null;
    const postCard = (d, who = subject) => (d ? {
        text: clip(textOf(d), 260), date: d.post_date, platform: platformName(d.platform),
        account: accountLabel(d).name, handle: accountLabel(d).handle, voice: VOICE_LABEL[d._voice],
        engagement: d._eng, url: d.tweet_url || null, topic: d.analysis?.topic && d.analysis.topic !== 'None' ? d.analysis.topic : null,
        side: sideFor(d, who),
    } : null);

    const peaks = daily.filter((x) => x.n >= Math.max(FLOOR.day, avgPerDay * 1.5))
        .sort((a, b) => b.n - a.n).slice(0, 3)
        .map((x) => ({ ...x, ratio: avgPerDay ? Math.round((x.n / avgPerDay) * 10) / 10 : null, trigger: postCard(topPostOf(byDay.get(x.day))) }));

    /* ── topics ───────────────────────────────────────────────────────── */
    const topicStats = (list, plist) => {
        const m = new Map();
        const get = (k) => { if (!m.has(k)) m.set(k, { topic: k, n: 0, pro: 0, anti: 0, neutral: 0, prev: 0, owned: 0, pub: [] }); return m.get(k); };
        for (const d of list) {
            const k = d.analysis?.topic; if (!k || k === 'None') continue;
            const r = get(k); r.n += 1;
            if (d._voice === 'owned') r.owned += 1;
            if (d._voice === 'organic') { r.pub.push(d); const s = sideFor(d); if (s in r) r[s] += 1; }
        }
        for (const d of plist) { const k = d.analysis?.topic; if (k && m.has(k)) m.get(k).prev += 1; }
        // Growth is in SHARE of the conversation, so a change in how much we
        // collected does not read as a topic rising or falling.
        return [...m.values()].map((r) => ({
            ...r, sided: r.pro + r.anti, net: net(r.pro, r.anti),
            growth: r.prev >= 5 && list.length && plist.length
                ? change(r.n / list.length, r.prev / plist.length) : null,
            share_now: list.length ? pct(r.n, list.length) : null,
            share_prev: plist.length ? pct(r.prev, plist.length) : null,
        })).sort((a, b) => b.n - a.n);
    };
    const topics = topicStats(cur, prev);
    const topicVolume = topics.reduce((a, t) => a + t.n, 0);

    /* ── hashtags ─────────────────────────────────────────────────────── */
    const hashtags = (() => {
        const m = new Map();
        for (const d of cur) {
            const tags = new Set((textOf(d).match(HASHTAG_RX) || []).map((t) => t.toLowerCase()));
            for (const t of tags) {
                if (!m.has(t)) m.set(t, { tag: t, n: 0, pro: 0, anti: 0, forms: new Map(), accounts: new Map(), voices: new Map() });
                const r = m.get(t); r.n += 1;
                const original = (textOf(d).match(HASHTAG_RX) || []).find((x) => x.toLowerCase() === t) || t;
                r.forms.set(original, (r.forms.get(original) || 0) + 1);
                const s = sideFor(d); if (s === 'pro') r.pro += 1; if (s === 'anti') r.anti += 1;
                const a = accountLabel(d); const ak = accountKey(d);
                r.accounts.set(ak, { ...a, n: (r.accounts.get(ak)?.n || 0) + 1 });
                r.voices.set(d._voice, (r.voices.get(d._voice) || 0) + 1);
            }
        }
        return [...m.values()].filter((r) => r.n >= FLOOR.hashtag).sort((a, b) => b.n - a.n).slice(0, 6).map((r) => {
            const amps = [...r.accounts.values()].sort((a, b) => b.n - a.n);
            const topVoice = [...r.voices.entries()].sort((a, b) => b[1] - a[1])[0];
            const concentrated = amps[0] && amps[0].n / r.n > 0.5;
            return {
                tag: [...r.forms.entries()].sort((a, b) => b[1] - a[1])[0][0], n: r.n,
                direction: r.pro + r.anti < 3 ? 'neutral' : r.pro >= r.anti ? 'supportive' : 'hostile',
                amplifiers: amps.slice(0, 2).map((a) => a.handle || a.name),
                source: concentrated ? 'Concentrated (one account)' : VOICE_LABEL[topVoice?.[0]] || 'Public',
            };
        });
    })();

    /* ── accounts ─────────────────────────────────────────────────────── */
    const accountStats = (list) => {
        const m = new Map();
        for (const d of list) {
            const k = accountKey(d); if (!k || isUnattributed(d)) continue;
            if (!m.has(k)) m.set(k, { ...accountLabel(d), voice: d._voice, n: 0, eng: 0, pro: 0, anti: 0, platforms: new Set() });
            const r = m.get(k); r.n += 1; r.eng += d._eng; r.platforms.add(platformName(d.platform));
            const s = sideFor(d); if (s === 'pro') r.pro += 1; if (s === 'anti') r.anti += 1;
        }
        return [...m.values()].map((r) => ({
            name: r.name, handle: r.handle, voice: r.voice, posts: r.n, engagement: r.eng,
            platforms: [...r.platforms], stance: r.pro + r.anti < 2 ? 'Neutral' : r.pro >= r.anti ? 'Supportive' : 'Critical',
        }));
    };
    const accounts = accountStats(cur);
    const byVoice = (v) => accounts.filter((a) => a.voice === v);
    // Two posts at least: one viral post makes a moment, not an amplifier.
    const topPublic = byVoice('organic').filter((a) => a.posts >= 2)
        .sort((a, b) => b.engagement - a.engagement || b.posts - a.posts);
    const topOfficial = byVoice('owned').sort((a, b) => b.posts - a.posts);
    const topOpposition = byVoice('opposition').sort((a, b) => b.posts - a.posts);

    /* New voices: public accounts with no post before this period. */
    const newVoices = await (async () => {
        const attributed = curPub.filter((d) => !isUnattributed(d));
        const pubHandles = [...new Set(attributed.map((d) => d.posted_by?.handle).filter(Boolean))];
        if (!pubHandles.length) return null;
        const seenBefore = new Set(await scopedCollection(db, 'grievances')
            .distinct('posted_by.handle', { 'posted_by.handle': { $in: pubHandles }, post_date: { $lt: from }, ...collectedBy }));
        const fresh = attributed.filter((d) => !seenBefore.has(d.posted_by?.handle));
        if (!fresh.length) return { accounts: 0 };
        const t = tally(fresh);
        return {
            accounts: new Set(fresh.map(accountKey)).size, posts: fresh.length,
            share: pct(fresh.length, curPub.length), net: t.net, sided: t.sided,
        };
    })();

    const concentration = (() => {
        const top = topPublic.slice().sort((a, b) => b.posts - a.posts)[0];
        if (!top || !curPub.length) return null;
        const top5 = topPublic.slice().sort((a, b) => b.posts - a.posts).slice(0, 5).reduce((a, x) => a + x.posts, 0);
        return { top: { name: top.name, handle: top.handle, posts: top.posts, share: pct(top.posts, curPub.length) },
            top5_share: pct(top5, curPub.length), top5_posts: top5, public_posts: curPub.length };
    })();

    /* ── geography, platform, language ───────────────────────────────── */
    const groupBy = (list, keyFn) => {
        const m = new Map();
        for (const d of list) { const k = keyFn(d); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(d); }
        return m;
    };
    const districtTagged = cur.filter((d) => d.detected_location?.district).length;
    const prevDistricts = groupBy(prevPub, (d) => d.detected_location?.district);
    const districts = [...groupBy(cur, (d) => d.detected_location?.district).entries()].map(([name, list]) => {
        const p = tally(pub(list)); const pp = tally(prevDistricts.get(name) || []);
        return { name, n: list.length, share: pct(list.length, districtTagged), net: p.sided >= FLOOR.sided ? p.net : null,
            anti: p.anti,
            neg_share: p.sided >= FLOOR.district ? p.neg_share : null, sided: p.sided,
            prev_neg_share: pp.sided >= FLOOR.district ? pp.neg_share : null };
    }).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n);
    // 5+ critical posts: three posts in a district is noise, not a hotspot.
    const hotspots = districts.filter((x) => x.neg_share !== null && x.neg_share >= 30 && x.anti >= 5)
        .sort((a, b) => b.neg_share - a.neg_share).slice(0, 3);

    const platforms = [...groupBy(cur, (d) => platformName(d.platform)).entries()].map(([name, list]) => {
        const p = tally(pub(list));
        return { name, n: list.length, share: pct(list.length, cur.length), net: p.sided >= FLOOR.sided ? p.net : null };
    }).sort((a, b) => b.n - a.n);

    const languages = [...groupBy(cur, languageOf).entries()].map(([name, list]) => {
        const p = tally(pub(list));
        return { name, n: list.length, share: pct(list.length, cur.length), net: p.sided >= FLOOR.sided ? p.net : null };
    }).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n);

    /* ── news ─────────────────────────────────────────────────────────── */
    /* Headlines are matched on the subject's aliases as written — Telugu and
     * Hindi included. Matching the romanised key alone found 143 of 1,090
     * headlines naming the CM in one month (in the cloned deployment). */
    // "ex-/former Deputy CM", "మాజీ ఉపముఖ్యమంత్రి/డిప్యూటీ సీఎం" and "पूर्व उपमुख्यमंत्री" name a former
    // Deputy CM (AP had five under the YSRCP government), so they are removed before
    // the role aliases ("Deputy CM Pawan") are tried.
    const FORMER_RX = /\b(ex-?|former)\s*(ap|andhra)?\s*(deputy cm|deputy chief minister|dy\.? ?cm)|మాజీ\s*(ఉపముఖ్యమంత్రి|డిప్యూటీ సీఎం)|पूर्व\s*(उपमुख्यमंत्री|डिप्टी सीएम)/gi;
    const namesSubjectHeadline = (a) => {
        const t = `${a.title || ''} ${a.title_english || ''}`.toLowerCase().replace(FORMER_RX, ' ');
        return subject.aliases.some((al) => t.includes(al));
    };
    const news = (() => {
        const list = subject ? articles.filter(namesSubjectHeadline) : articles;
        if (!list.length) return null;
        const src = new Map();
        for (const a of list) {
            const k = String(a.source_name || 'Unknown').replace(/\s+[–-]\s+(Andhra Pradesh|AP|Amaravati|Vijayawada|Visakhapatnam|Tirupati|Guntur)$/i, '');
            if (!src.has(k)) src.set(k, { name: k, n: 0, pro: 0, anti: 0 });
            const r = src.get(k); r.n += 1;
            const s = PRO.has(a.political_stance) ? 'pro' : ANTI.has(a.political_stance) ? 'anti' : null;
            const ss = subject?.side === 'opposition' ? (s === 'pro' ? 'anti' : s === 'anti' ? 'pro' : s) : s;
            if (ss) r[ss] += 1;
        }
        const pro = list.filter((a) => PRO.has(a.political_stance)).length;
        const anti = list.filter((a) => ANTI.has(a.political_stance)).length;
        const sp = subject?.side === 'opposition' ? [anti, pro] : [pro, anti];
        const toneOf = (r) => (r.pro + r.anti < 3 ? 'Neutral' : r.pro >= r.anti ? 'Supportive' : 'Critical');
        /* Where the headlines come from: the newspaper RSS feeds, and the state's
         * main papers one by one (every article in the window, and those naming the subject). */
        const PAPERS = [
            ['Eenadu', /eenadu|ఈనాడు/i],
            ['Sakshi', /sakshi|సాక్షి/i],
            ['Andhra Jyothy', /andhra ?jyothy|andhra ?jyothi|ఆంధ్రజ్యోతి|ఆంధ్ర జ్యోతి/i],
            ['Vaartha', /vaartha|వార్త/i],
            ['Prajasakti', /prajasakti|ప్రజాశక్తి/i],
            ['Deccan Chronicle', /deccan chronicle/i],
            ['The Hans India', /hans india/i],
            ['The Hindu', /the hindu\b/i],
        ];
        const sources = {
            articles: articles.length,
            rss: articles.filter((a) => a.source_type === 'rss').length,
            outlets: new Set(articles.map((a) => a.source_name).filter(Boolean)).size,
            papers: PAPERS.map(([name, rx]) => {
                const all = articles.filter((a) => rx.test(a.source_name || ''));
                const named = list.filter((a) => rx.test(a.source_name || ''));
                const pr = named.filter((a) => PRO.has(a.political_stance)).length;
                const an = named.filter((a) => ANTI.has(a.political_stance)).length;
                const [f, c] = subject?.side === 'opposition' ? [an, pr] : [pr, an];
                return { name, articles: all.length, naming: named.length, pro: f, anti: c };
            }),
        };
        return {
            sources,
            n: list.length, net: net(sp[0], sp[1]), pro: sp[0], anti: sp[1],
            outlets: [...src.values()].sort((a, b) => b.n - a.n).slice(0, 4)
                .map((r) => ({ name: r.name, n: r.n, anti: r.anti, tone: toneOf(r) })),
            // Outlets that ran critical headlines, so the media view is not supportive-only.
            critical_outlets: [...src.values()].filter((r) => r.anti >= 2).sort((a, b) => b.anti - a.anti).slice(0, 4)
                .map((r) => ({ name: r.name, n: r.n, anti: r.anti })),
            // What the critical coverage said: the latest critical headlines, as published.
            critical_headlines: list.filter((a) => (subject?.side === 'opposition' ? PRO : ANTI).has(a.political_stance))
                .sort((a, b) => new Date(b.published_date) - new Date(a.published_date)).slice(0, 4)
                .map((a) => ({ title: clip(String(a.title || a.title_english || '').replace(/\s+/g, ' ').trim(), 170),
                    source: a.source_name || null, date: a.published_date })),
        };
    })();

    /* ── risk ─────────────────────────────────────────────────────────── */
    const flagged = cur.filter((d) => CRITICAL_INTENTS.has(intentOf(d)) || HIGH_INTENTS.has(intentOf(d)));
    const spreadOf = (eng) => (eng >= 2000 ? 'High' : eng >= 300 ? 'Medium' : 'Low');
    const risks = [];
    /*
     * Classifier-flagged content: ONE row per severity, not one per label.
     * Five near-identical rows ("9 posts flagged for…") crowded the issue
     * risks out of the register and repeated the same action five times.
     */
    for (const critical of [true, false]) {
        const list = flagged.filter((d) => CRITICAL_INTENTS.has(intentOf(d)) === critical);
        if (list.length < 3) continue;
        const kinds = [...groupBy(list, intentOf).entries()].sort((a, b) => b[1].length - a[1].length)
            .map(([intent, l]) => `${INTENT_LABEL[intent] || intent.replace(/_/g, ' ')} (${l.length})`);
        const eng = list.reduce((a, d) => a + d._eng, 0);
        const ex = topPostOf(list);
        risks.push({
            kind: 'content', severity: critical ? 'High' : 'Medium',
            risk: `${list.length} posts flagged for ${critical ? 'threats or violence' : 'hate, abuse or misinformation'}`,
            evidence: `${kinds.join(', ')}${ex ? `. Most engaged: ${accountLabel(ex).handle || accountLabel(ex).name} (${platformName(ex.platform)})` : ''}`,
            spread: spreadOf(eng),
            action: critical ? 'Confirm each flagged post by hand (annex); report confirmed threats to the platform and, where credible, to police.'
                : 'Confirm by hand; report the most-engaged confirmed posts to the platform.',
            owner: critical ? 'Social media cell with police cyber cell' : 'Social media cell',
            when: critical ? '24 hours' : 'This week',
            classifier: true,
            weight: (critical ? 3 : 2) * 1000 + list.length,
        });
    }
    const adverse = topics.filter((t) => t.sided >= FLOOR.topic && t.anti > t.pro).sort((a, b) => (b.anti - b.pro) - (a.anti - a.pro));
    for (const t of adverse.slice(0, 3)) {
        const sharp = t.anti >= 2 * t.pro && t.anti >= 15;
        // Who is behind the criticism: a few accounts posting repeatedly is a
        // campaign, many accounts is a broad mood — the response differs.
        const critics = new Map();
        for (const d of t.pub) if (sideFor(d) === 'anti') { const k = accountKey(d); critics.set(k, (critics.get(k) || 0) + 1); }
        const top3 = [...critics.values()].sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
        const concentrated = t.anti >= 6 && top3 / t.anti >= 0.6;
        const themeHit = AGENDA_THEMES.find((th) => t.pub.filter((d) => sideFor(d) === 'anti' && th.rx.test(textOf(d))).length >= t.anti * 0.5);
        risks.push({
            kind: 'issue', topic: t.topic, severity: sharp ? 'High' : 'Medium',
            risk: `Criticism on ${t.topic}${themeHit ? ` (${themeHit.label.toLowerCase()})` : ''}`,
            evidence: `${t.anti} critical against ${t.pro} supportive public posts from ${critics.size} accounts`
                + (concentrated ? `; ${top3} of the ${t.anti} came from 3 accounts (concentrated)` : '')
                + (t.share_prev !== null && t.share_now !== null ? `; share of conversation ${t.share_prev}% → ${t.share_now}%` : ''),
            concentrated, accounts: critics.size,
            owner: 'Media team with the concerned department',
            spread: t.growth === null ? 'Steady' : t.growth > 20 ? 'Rising' : t.growth < -20 ? 'Falling' : 'Steady',
            action: concentrated
                ? `Answer the ${themeHit ? themeHit.label.toLowerCase() : t.topic.toLowerCase()} concern on record with facts, and review the accounts posting most of the criticism.`
                : `Put ${subject ? `${subject.name}'s` : "the government's"} position on ${t.topic} on record, with facts and figures.`,
            when: sharp ? '48 hours' : 'This week',
            weight: (sharp ? 2.5 : 1.5) * 1000 + t.anti,
        });
    }
    if (concentration && concentration.top.share >= 8 && concentration.top.posts >= 20) {
        risks.push({
            kind: 'concentration', severity: 'Medium',
            risk: `One account drives ${concentration.top.share}% of public conversation (${concentration.top.posts} posts)`,
            evidence: `${concentration.top.handle || concentration.top.name}: ${concentration.top.posts} posts`,
            spread: 'Contained', action: 'Read its figures separately; check whether the account is coordinated with others.',
            owner: 'Analyst team', when: 'Watch', weight: 1200,
        });
    }
    for (const h of hotspots.slice(0, 1)) {
        risks.push({
            kind: 'district', severity: h.neg_share >= 50 ? 'High' : 'Medium',
            risk: `Negative sentiment in ${h.name}`,
            evidence: `${h.neg_share}% critical (${h.anti} of ${h.sided} public posts that took a side)`,
            spread: h.prev_neg_share !== null && h.neg_share > h.prev_neg_share + 5 ? 'Rising' : 'Local',
            action: `Brief the ${h.name} district team and local representatives on the issues raised.`,
            owner: 'District team',
            when: 'This week', weight: 1100 + h.neg_share,
        });
    }
    const netDrop = T.pub.net !== null && T.prevPub.net !== null && T.prevPub.sided >= 20 ? T.pub.net - T.prevPub.net : null;
    if (netDrop !== null && netDrop <= -10) {
        risks.push({
            kind: 'trend', severity: netDrop <= -20 ? 'High' : 'Medium',
            risk: 'Public sentiment weakening', evidence: `Net sentiment ${T.prevPub.net} → ${T.pub.net} (${netDrop} pts)`,
            spread: 'Broad', action: 'Identify the posts behind the fall and respond on the issues driving it.',
            owner: 'Media team',
            when: '48 hours', weight: 2000 - netDrop,
        });
    }
    risks.sort((a, b) => b.weight - a.weight);

    /* ── opportunities ────────────────────────────────────────────────── */
    const opportunities = topics
        .filter((t) => t.pro >= 10 && t.anti <= t.pro * 0.2)
        .map((t) => ({ topic: t.topic, pro: t.pro, anti: t.anti, owned: t.owned, gap: t.pro - t.owned }))
        .filter((o) => o.owned < o.pro)
        .sort((a, b) => b.gap - a.gap).slice(0, 2)
        .map((o) => ({
            ...o, item: `${o.topic}: public support is strong`,
            evidence: `${o.pro} supportive vs ${o.anti} critical public posts; ${o.owned} posts from official and party accounts`,
            response: `Amplify ${o.topic} from official accounts with on-ground results.`,
        }));

    /* ── developments (top 5 stories of the period) ───────────────────── */
    const dirOf = (n2) => (n2 === null ? 'Neutral' : n2 >= 20 ? 'Positive' : n2 <= -20 ? 'Negative' : 'Mixed');
    const developments = [];
    for (const p of peaks.slice(0, 2)) {
        if (!p.trigger) continue;
        developments.push({
            title: `${p.trigger.topic ? `${p.trigger.topic}: ` : ''}${clip(p.trigger.text, 110)}`,
            why: `Busiest day, ${humanDay(p.day)}: ${p.n} posts, ${p.ratio}× the daily average`,
            volume: p.n, sentiment: dirOf(p.pub_net), trend: 'up', day: p.day,
        });
    }
    if (adverse[0]) {
        const t = adverse[0];
        const issueRisk = risks.find((r) => r.kind === 'issue' && r.topic === t.topic);
        developments.push({ title: issueRisk?.concentrated ? `${issueRisk.risk.replace('Criticism on ', 'Concentrated criticism on ')}` : `Criticism concentrated on ${t.topic}`,
            why: `The most critical issue: ${t.anti} against ${t.pro} for`,
            volume: t.n, sentiment: 'Negative', trend: t.growth === null ? 'flat' : t.growth > 10 ? 'up' : t.growth < -10 ? 'down' : 'flat' });
    }
    const rising = topics.filter((t) => t.n >= 15 && t.growth !== null && t.growth >= 25 && !developments.some((x) => x.title.includes(t.topic)))
        .sort((a, b) => b.growth - a.growth)[0];
    if (rising) {
        developments.push({ title: `${rising.topic} is rising`, why: `Share of the conversation up from ${rising.share_prev}% (${rising.prev} posts) to ${rising.share_now}% (${rising.n} posts)`,
            volume: rising.n, sentiment: dirOf(rising.sided >= FLOOR.sided ? rising.net : null), trend: 'up' });
    }
    if (opportunities[0] && developments.length < 5) {
        const o = opportunities[0];
        developments.push({ title: `Strong public support on ${o.topic}`, why: `${o.pro} supportive vs ${o.anti} critical, little official amplification`,
            volume: topics.find((t) => t.topic === o.topic)?.n || o.pro, sentiment: 'Positive', trend: 'flat' });
    }
    const GENERIC_TAG = new Set([stateName, `${stateName}news`, 'andhrapradesh', 'ap', 'apnews', 'andhra', 'ఆంధ్రప్రదేశ్', 'ఏపీ', 'cg', 'cgnews', 'india', 'news', 'bjp', 'tdp', 'ysrcp', 'congress', 'janasena', 'jsp']
        .map((x) => `#${String(x).toLowerCase().replace(/\s+/g, '')}`));
    const leadTag = hashtags.find((h) => !GENERIC_TAG.has(h.tag.toLowerCase())
        && !(subject && [...subject.keys].some((k) => nameKey(h.tag) === k)));
    if (leadTag && developments.length < 5) {
        const h = leadTag;
        developments.push({ title: `${h.tag} led the hashtags`, why: `Pushed by ${h.amplifiers.join(', ')}`, volume: h.n,
            sentiment: h.direction === 'supportive' ? 'Positive' : h.direction === 'hostile' ? 'Negative' : 'Neutral', trend: 'flat' });
    }
    if (newVoices && newVoices.share >= 20 && developments.length < 5) {
        developments.push({ title: `${newVoices.accounts} new public accounts joined the conversation`,
            why: `${newVoices.share}% of public posts (${newVoices.posts}) came from accounts not seen before`, volume: newVoices.posts,
            sentiment: dirOf(newVoices.sided >= FLOOR.sided ? newVoices.net : null), trend: 'up' });
    }

    /* ── share of voice (subject vs peers, or our side vs opposition) ─── */
    const leaderMentions = (list, who) => list.filter((d) => [...who.keys].some((k) => d._keys.has(k))).length;
    const peers = (() => {
        if (!subject) return [];
        // One pass over the period, counting every roster leader named.
        const tallyByName = new Map();
        for (const d of curAll) for (const nm of d._leaders) tallyByName.set(nm, (tallyByName.get(nm) || 0) + 1);
        const counts = ROSTER
            // TDP and BJP leaders are coalition partners, not rivals: never benchmarked.
            .filter((l) => l.side !== 'ally' && l.name !== subject.name && ![...l.keys].some((k) => subject.keys.has(k)))
            .map((l) => ({ l, n: tallyByName.get(l.name) || 0 }))
            .filter((x) => x.n >= 10);
        const other = counts.filter((x) => x.l.side !== subject.side).sort((a, b) => b.n - a.n).slice(0, 3);
        const same = counts.filter((x) => x.l.side === subject.side).sort((a, b) => b.n - a.n);
        return [...other, ...same].slice(0, 3).map((x) => x.l);
    })();

    const sovGroups = (() => {
        if (subject) {
            const all = [subject, ...peers.map((l) => ({ name: l.name, keys: l.keys, side: l.side }))];
            return all;
        }
        return null;
    })();
    let sovCount = null; // the count behind the last share-of-voice figure
    const shareOfVoice = (list) => {
        if (sovGroups) {
            const counts = sovGroups.map((g) => leaderMentions(list, g));
            const total = counts.reduce((a, b) => a + b, 0);
            sovCount = { n: counts[0], total };
            return total ? pct(counts[0], total) : null;
        }
        // Statewide: posts naming our side's leaders vs the opposition's.
        let ours = 0; let theirs = 0;
        for (const d of list) {
            let o = false; let t = false;
            for (const k of d._keys) { const r = KEY_TO_LEADER.get(k); if (r) { if (r.side === 'opposition') t = true; else o = true; } }
            if (o) ours += 1; if (t) theirs += 1;
        }
        sovCount = { n: ours, total: ours + theirs };
        return ours + theirs ? pct(ours, ours + theirs) : null;
    };
    const sovCur = shareOfVoice(subject ? curAll : cur); const sovCurCount = sovCount;
    const sovPrev = shareOfVoice(subject ? prevAll : prev); const sovPrevCount = sovCount;
    const sov = { cur: sovCur, prev: sovPrev, count: sovCurCount, prev_count: sovPrevCount,
        label: subject ? (peers.length ? `vs ${peers.map((p) => p.name).join(', ')}` : null) : 'government side vs opposition' };

    /*
     * ── Goodwill Index ──────────────────────────────────────────────
     * One 0–100 score per period from three ratios, each comparable across
     * periods whatever the collection volume:
     *   public mood    — public net sentiment, rescaled: (net + 100) ÷ 2
     *   press          — favourable headlines ÷ all headlines naming the leader
     *   share of voice — leader's mentions ÷ leader + named peers
     * Equal weights; each part is rounded first, so the index can be checked
     * by hand from the parts printed beside it. A period whose base is too
     * small for any part gets no index rather than a guessed one. Print
     * prominence needs print editions, which are not monitored yet.
     */
    const GW_FLOOR = { sided: 30, headlines: 20, sov: 50 };
    const goodwill = subject ? (() => {
        const periodOf = (fromD, toD, posts, arts, pubT, sovV, sovC) => {
            const p = pubT || tally(pub(posts.filter(subject.match)));
            const l = arts.filter(namesSubjectHeadline);
            const hp = l.filter((a) => PRO.has(a.political_stance)).length;
            const ha = l.filter((a) => ANTI.has(a.political_stance)).length;
            const fav = subject.side === 'opposition' ? ha : hp;
            let sv = sovV; let sc = sovC;
            if (sv === undefined) { sv = shareOfVoice(posts); sc = sovCount; }
            const parts = {
                mood: p.sided >= GW_FLOOR.sided && p.net !== null ? Math.round((p.net + 100) / 2) : null,
                press: l.length >= GW_FLOOR.headlines ? Math.round((fav / l.length) * 100) : null,
                sov: sv !== null && sc && sc.total >= GW_FLOOR.sov ? Math.round(sv) : null,
            };
            const have = Object.values(parts).filter((v) => v !== null);
            const svPub = shareOfVoice(posts.filter((d) => d._voice === 'organic')); const scPub = sovCount;
            return {
                sov_public: svPub, sov_public_n: scPub?.n ?? null, sov_public_total: scPub?.total ?? null,
                from: istDay(fromD), to: istDay(toD),
                index: have.length === 3 ? Math.round(have.reduce((a, b) => a + b, 0) / 3) : null,
                parts,
                base: { net: p.net, sided: p.sided, headlines: l.length, favourable: fav, sov: sv, sov_n: sc?.n ?? null, sov_total: sc?.total ?? null },
            };
        };
        const older = olderArticles.filter((a) => new Date(a.published_date) < prevFrom);
        const prevArts = olderArticles.filter((a) => new Date(a.published_date) >= prevFrom);
        const periods = [
            periodOf(prev2From, new Date(prevFrom.getTime() - 1000), prev2Posts, older),
            periodOf(prevFrom, new Date(from.getTime() - 1000), prevAll, prevArts, T.prevPub, sovPrev, sovPrevCount),
            periodOf(from, to, curAll, articles, T.pub, sovCur, sovCurCount),
        ];
        return { periods, peers: peers.map((x) => x.name), floor: GW_FLOOR };
    })() : null;


    /* ── scorecard ────────────────────────────────────────────────────── */
    /* Volume rows ('pct') are compared only when collection was comparable. */
    const row = (key, label, curV, prevV, kind, count = null, prevCount = null) => {
        const blocked = kind === 'pct' && !comparable;
        return { key, label, cur: curV, prev: blocked ? null : prevV, kind, not_comparable: blocked, count, prev_count: prevCount,
            delta: blocked || curV === null || prevV === null || curV === undefined || prevV === undefined ? null
                : kind === 'pts' ? Math.round((curV - prevV) * 10) / 10 : change(curV, prevV) };
    };
    const scorecard = [
        row('mentions', 'Total mentions', T.all.n, T.prevAll.n, 'pct'),
        row('engagement', 'Engagement (likes, shares, comments)', T.all.eng, T.prevAll.eng, 'pct'),
        row('net', 'Net sentiment (public)', T.pub.sided >= FLOOR.sided ? T.pub.net : null, T.prevPub.sided >= FLOOR.sided ? T.prevPub.net : null, 'pts',
            { n: T.pub.sided, of: 'posts that took a side' }),
        row('negative', 'Negative share (public)', T.pub.sided >= FLOOR.sided ? T.pub.neg_share : null, T.prevPub.sided >= FLOOR.sided ? T.prevPub.neg_share : null, 'pts',
            { n: T.pub.anti, total: T.pub.sided }, { n: T.prevPub.anti }),
        ...(sov.cur !== null && sov.label ? [row('sov', `Share of voice ${sov.label}`, sov.cur, sov.prev, 'pts', sov.count, sov.prev_count)] : []),
        row('accounts', 'Unique accounts', accountsIn(cur), accountsIn(prev), 'pct'),
        // Platform mix moves this share (X is mostly public, and X collection fell), so it is compared only when collection was comparable.
        row('public', 'Share from the public', pct(curPub.length, cur.length), pct(prevPub.length, prev.length), comparable ? 'pts' : 'pct',
            { n: curPub.length, total: cur.length }, { n: prevPub.length }),
    ];

    /* ── status and verdict ───────────────────────────────────────────── */
    const negUp = T.pub.neg_share !== null && T.prevPub.neg_share !== null ? T.pub.neg_share - T.prevPub.neg_share : null;
    const highRisks = risks.filter((r) => r.severity === 'High');
    /*
     * Critical = a sharp fall in public sentiment (20+ points). Classifier
     * flags alone never make a report Critical — they await analyst review
     * and have proved unreliable — but a High flag row does raise it to
     * Rising concern.
     */
    /*
     * Rising concern = sentiment worsening (negative share +5 pts or net −10),
     * or a sharp issue that is both growing and broad-based. Shrinking or
     * campaign-driven criticism is reported as a risk, not as the status, and
     * classifier flags never set it (reviewed 18 Nov: 0 of 31 flagged "threat"
     * posts were credible threats).
     */
    const growingBroad = highRisks.some((r) => r.kind === 'issue' && !r.concentrated
        && (topics.find((t) => t.topic === r.topic)?.growth ?? 0) > 20);
    const status = netDrop !== null && netDrop <= -20
        ? 'Critical'
        : growingBroad || (negUp !== null && negUp >= 5) || (netDrop !== null && netDrop <= -10) ? 'Rising concern' : 'Stable';
    const statusReason = status === 'Critical' ? `Public net sentiment fell ${-netDrop} points.`
        : status === 'Rising concern'
            ? (growingBroad ? 'Sharp criticism on an issue that is growing and broad-based.' : 'Public sentiment is worsening against the previous period.')
            : 'Public sentiment is steady or improving; criticism is limited, concentrated or shrinking.';

    /* ── agenda themes (reviewers: the topic list hides paddy, Rajyotsav, Naxalism…) ── */
    const themes = AGENDA_THEMES.map((th) => {
        const list = cur.filter((d) => th.rx.test(textOf(d)));
        const prevN = prev.filter((d) => th.rx.test(textOf(d))).length;   // previous period has no text: share only from cur
        const p = tally(pub(list));
        return { label: th.label, n: list.length, share: pct(list.length, cur.length), net: p.sided >= FLOOR.sided ? p.net : null,
            pro: p.pro, anti: p.anti, prev_n: prevN || null };
    }).filter((t) => t.n >= 5).sort((a, b) => b.n - a.n);

    /* ── collection pauses: days in the window on which the collector stored
     *    almost nothing (by collection time, not post time) ─────────── */
    const collectionGaps = await (async () => {
        try {
            const rows = await scopedCollection(db, 'grievances').aggregate([
                { $match: { created_at: { $gte: from, $lte: to } } },
                { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: '+05:30' } }, n: { $sum: 1 } } },
            ]).toArray();
            const got = new Map(rows.map((r) => [r._id, r.n]));
            const counts = uniqDays.map((k) => got.get(k) || 0);
            const sorted = [...counts].sort((a, b) => a - b);
            const median = sorted[Math.floor(sorted.length / 2)] || 0;
            const low = uniqDays.filter((k, i) => counts[i] < Math.max(1, median * 0.15));
            // consecutive days → ranges
            const ranges = [];
            for (const k of low) {
                const last = ranges[ranges.length - 1];
                if (last && (new Date(`${k}T00:00:00Z`) - new Date(`${last.to}T00:00:00Z`)) === 86400000) last.to = k;
                else ranges.push({ from: k, to: k });
            }
            return ranges;
        } catch (e) { return []; }
    })();

    /* ── collection: why volume differs between periods ─────────────── */
    const collection = (() => {
        const perDayCur = curAll.length / Math.max(1, uniqDays.length);
        const perDayPrev = prevAll.length / Math.max(1, uniqDays.length);
        const allByDay = new Map();
        for (const d of curAll) allByDay.set(d._day, (allByDay.get(d._day) || 0) + 1);
        const lowDays = uniqDays.filter((k) => (allByDay.get(k) || 0) < perDayCur * 0.4);
        const platCount = (list) => list.reduce((m, d) => { const k = platformName(d.platform); m[k] = (m[k] || 0) + 1; return m; }, {});
        const pc = platCount(curAll); const pp = platCount(prevAll);
        const byPlatform = [...new Set([...Object.keys(pc), ...Object.keys(pp)])]
            .map((name) => ({ name, cur: pc[name] || 0, prev: pp[name] || 0 })).sort((a, b) => (b.prev - b.cur) - (a.prev - a.cur));
        return { cur: curAll.length, prev: prevAll.length, per_day_cur: Math.round(perDayCur), per_day_prev: Math.round(perDayPrev),
            ratio: collectionRatio ? Math.round(collectionRatio * 100) / 100 : null, comparable, low_days: lowDays,
            by_platform: byPlatform, gaps: collectionGaps };
    })();

    /* ── flagged posts for hand review (evidence annex) ─────────────── */
    // Threat / violence flags first (the evidence log reviewers asked for), then the rest; by engagement within each.
    const sev = (d) => (CRITICAL_INTENTS.has(intentOf(d)) ? 1 : 0);
    const flaggedEvidence = [...flagged].sort((a, b) => sev(b) - sev(a) || b._eng - a._eng).map((d) => ({
        date: d.post_date, platform: platformName(d.platform), account: accountLabel(d).name, handle: accountLabel(d).handle,
        voice: VOICE_LABEL[d._voice], category: INTENT_LABEL[intentOf(d)] || intentOf(d).replace(/_/g, ' '),
        severity: CRITICAL_INTENTS.has(intentOf(d)) ? 'High' : 'Medium',
        engagement: d._eng, url: d.tweet_url || null, text: clip(textOf(d), 140),
    }));

    /* ── story: what the period means, in the posts' own words ──────────
     *
     * Reviewers' complaint about the earlier brief: a reader in the CMO got
     * counts and had to work out the story. These blocks carry the story —
     * which grievance, said how and by whom; which attack lines the
     * opposition ran; what landed — so each section can lead with its point.
     * Every number here is a count of posts in the same window as the rest.
     */
    /* Shared helpers: messages (one post cross-posted is one message), quotes, issue of a post. */
    // One message cross-posted on several platforms, or re-posted, is one message.
    const msgKey = (d) => textOf(d).replace(/https?:\/\/\S+/g, ' ').replace(/[@#][^\s]+/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase().slice(0, 70);
    const messages = (list) => {
        const m = new Map();
        for (const d of list) {
            const k = msgKey(d) || String(d._id);
            if (!m.has(k)) m.set(k, { top: d, eng: 0, posts: 0, platforms: new Set() });
            const r = m.get(k);
            r.eng += d._eng; r.posts += 1; r.platforms.add(platformName(d.platform));
            if (d._eng > r.top._eng) r.top = d;
        }
        return [...m.values()].sort((a, b) => b.eng - a.eng);
    };
    const quoteOf = (msg, len = 230) => ({
        text: clip(textOf(msg.top), len), account: accountLabel(msg.top).name, handle: accountLabel(msg.top).handle,
        voice: VOICE_LABEL[msg.top._voice], platforms: [...msg.platforms], engagement: msg.eng, posts: msg.posts,
        date: msg.top.post_date, url: msg.top.tweet_url || null,
        topic: msg.top.analysis?.topic && msg.top.analysis.topic !== 'None' ? msg.top.analysis.topic : null,
        owner: TOPIC_OWNER[msg.top.analysis?.topic] || null,
    });
    // Quotes from different accounts, so one voice is not quoted twice.
    const quotesFrom = (list, k, len) => {
        const out = []; const seen = new Set();
        for (const msg of messages(list)) {
            const a = accountKey(msg.top);
            if (seen.has(a)) continue;
            seen.add(a); out.push(quoteOf(msg, len));
            if (out.length >= k) break;
        }
        return out;
    };
    /** The hashtag a group of posts rallies behind (≥3 posts and ≥30% of them). */
    const rallyTag = (list) => {
        const m = new Map();
        for (const d of list) {
            for (const t of new Set((textOf(d).match(HASHTAG_RX) || []))) {
                const k = t.toLowerCase();
                if (!m.has(k)) m.set(k, { tag: t, n: 0 });
                m.get(k).n += 1;
            }
        }
        // Generic tags (#AndhraPradesh, #AP, the leader's own name) say nothing about the issue.
        const top = [...m.values()].filter((x) => !GENERIC_TAG.has(x.tag.toLowerCase())
            && !(subject && [...subject.keys].some((k) => nameKey(x.tag) === k))).sort((a, b) => b.n - a.n)[0];
        return top && top.n >= 3 && top.n >= list.length * 0.3 ? top : null;
    };
    const span = (list) => {
        const t = list.map((d) => new Date(d.post_date).getTime()).filter((x) => !Number.isNaN(x));
        return t.length ? { first: istDay(new Date(Math.min(...t))), last: istDay(new Date(Math.max(...t))) } : {};
    };
    const countBy = (list, fn) => [...groupBy(list, fn).entries()].map(([k, l]) => ({ name: k, n: l.length })).sort((a, b) => b.n - a.n);

    /*
     * ── Scheme goodwill ─────────────────────────────────────────────
     * The government's flagship schemes, ranked by how ordinary people talk
     * about them, so the CMO sees what to amplify as well as what to fix.
     * Every collected post in the window counts (a post about a scheme need
     * not name the leader), matched on the scheme's names as written.
     * Side is government-relative: favourable to the scheme is favourable to
     * the government that runs it.
     */
    // The umbrella "Super Six" entity and flagship projects are not
    // beneficiary schemes in their own right.
    const NOT_A_SCHEME = new Set(['Super Six Schemes', 'Amaravati Capital', 'Polavaram Project']);
    const SCHEME_OWNER = {
        'Talliki Vandanam (₹15,000 a year per school-going child, paid to the mother)': 'School Education department',
        'Annadata Sukhibhava (farmer income support)': 'Agriculture department',
        'Deepam-2 (three free LPG cylinders a year)': 'Food & Civil Supplies department (Minister Nadendla Manohar, JSP)',
        'Stree Shakti (free bus travel for women)': 'Transport department / APSRTC',
        'NTR Bharosa Pensions': 'Rural Development department / SERP',
        'Anna Canteens': 'Municipal Administration department',
        'Mega DSC (teacher recruitment)': 'School Education department',
        'Palle Panduga (village development works)': 'Panchayat Raj & Rural Development department (Deputy CM Pawan Kalyan, JSP)',
    };
    const SCHEME_FLOOR = 10; // public posts that took a side, before a scheme is rated
    const schemes = !vProfile && subject && subject.side !== 'opposition' ? (() => {
        const list = [
            // Beneficiary schemes and flagship programmes only: the umbrella
            // guarantee bundle and civic bodies are not schemes.
            ...Object.values(POLITICAL_ENTITIES).filter((e) => e.type === 'scheme' && !NOT_A_SCHEME.has(e.canonical))
                .map((e) => ({ name: e.canonical, aliases: e.aliases })),
            { name: 'PM Awas Yojana', aliases: ['pm awas', 'pradhan mantri awas', 'प्रधानमंत्री आवास', 'पीएम आवास'] },
        ];
        const lower = new Map();
        const low = (d) => { if (!lower.has(d)) lower.set(d, textOf(d).toLowerCase()); return lower.get(d); };
        return list.map((sc) => {
            const hit = (t) => sc.aliases.some((a) => t.includes(a));
            const posts = curAll.filter((d) => hit(low(d)));
            const pp = pub(posts);
            const t = tally(pp, null);
            const heads = articles.filter((a) => hit(`${a.title || ''} ${a.title_english || ''}`.toLowerCase()));
            const fav = pp.filter((d) => d._side === 'pro');
            const crit = pp.filter((d) => d._side === 'anti');
            return {
                name: sc.name, owner: SCHEME_OWNER[sc.name] || null, n: posts.length,
                owned: posts.filter((d) => d._voice === 'owned').length,
                public: pp.length, pro: t.pro, anti: t.anti, sided: t.sided,
                net: t.sided >= SCHEME_FLOOR ? t.net : null,
                news: { n: heads.length, pro: heads.filter((a) => PRO.has(a.political_stance)).length,
                    anti: heads.filter((a) => ANTI.has(a.political_stance)).length,
                    // the latest critical headline, as published: what the criticism is about
                    critical_latest: (() => {
                        const a = heads.filter((h) => ANTI.has(h.political_stance))
                            .sort((p, q) => new Date(q.published_date) - new Date(p.published_date))[0];
                        return a ? { title: clip(String(a.title || a.title_english || '').replace(/\s+/g, ' ').trim(), 150), source: a.source_name || null, date: a.published_date } : null;
                    })() },
                story: quotesFrom(fav, 1, 200)[0] || null,
                complaint: quotesFrom(crit, 1, 200)[0] || null,
            };
        }).filter((x) => x.n > 0).sort((a, b) => (b.net ?? -999) - (a.net ?? -999) || b.n - a.n);
    })() : null;

    /** The issue a post is about: an agenda theme with an issue first, then the classifier topic. */
    const issueOfPost = (d) => {
        const th = AGENDA_THEMES.find((x) => x.issue && x.rx.test(textOf(d)));
        if (th) return { label: th.issue, owner: th.owner, kind: 'demand' };
        const tp = d.analysis?.topic;
        return tp && tp !== 'None' ? { label: tp, owner: TOPIC_OWNER[tp] || 'Department concerned', kind: 'topic' } : null;
    };
    const story = (() => {
        /* Grievances: public criticism grouped by what it is about. */
        const issueOf = issueOfPost;
        const groups = new Map();
        for (const d of curPub) {
            const s = sideFor(d);
            if (s !== 'pro' && s !== 'anti') continue;
            const iss = issueOf(d);
            if (!iss) continue;
            if (!groups.has(iss.label)) groups.set(iss.label, { ...iss, pro: [], anti: [] });
            groups.get(iss.label)[s].push(d);
        }
        const grievances = [...groups.values()]
            .filter((g) => g.anti.length >= FLOOR.topic && g.anti.length > g.pro.length)
            .sort((a, b) => b.anti.length - a.anti.length).slice(0, 4)
            .map((g) => {
                const critics = new Map();
                for (const d of g.anti) {
                    const k = accountKey(d);
                    if (!critics.has(k)) critics.set(k, { name: accountLabel(d).name, n: 0 });
                    critics.get(k).n += 1;
                }
                const ranked = [...critics.values()].sort((a, b) => b.n - a.n);
                const top3 = ranked.slice(0, 3).reduce((a, x) => a + x.n, 0);
                return {
                    // demand: a specific ask (pay, procurement) that a dated answer can close;
                    // topic: scattered allegations under a classifier topic, answered with facts.
                    issue: g.label, owner: g.owner, kind: g.kind,
                    critical: g.anti.length, supportive: g.pro.length, net: net(g.pro.length, g.anti.length),
                    accounts: critics.size, top_accounts: ranked.slice(0, 3), top3_posts: top3,
                    concentrated: g.anti.length >= 6 && top3 / g.anti.length >= 0.6,
                    engagement: g.anti.reduce((a, d) => a + d._eng, 0),
                    hashtag: rallyTag(g.anti),
                    filed_under: countBy(g.anti, (d) => (d.analysis?.topic && d.analysis.topic !== 'None' ? d.analysis.topic : 'No topic')),
                    ...span(g.anti),
                    quotes: quotesFrom(g.anti, 2, 230),
                };
            });

        /* Attack lines from the other side's accounts. */
        const attackVoice = subject?.side === 'opposition' ? 'owned' : 'opposition';
        const attacks = cur.filter((d) => d._voice === attackVoice && sideFor(d) === 'anti');
        const opposition = attacks.length ? {
            posts: attacks.length, accounts: accountsIn(attacks),
            engagement: attacks.reduce((a, d) => a + d._eng, 0),
            topics: countBy(attacks, (d) => (d.analysis?.topic && d.analysis.topic !== 'None' ? d.analysis.topic : null)).slice(0, 4),
            lines: messages(attacks).slice(0, 5).map((m) => quoteOf(m, 210)),
        } : null;

        /* What landed: the subject's own side's most-engaged supportive posts, and public praise. */
        const friendVoice = subject?.side === 'opposition' ? 'opposition' : 'owned';
        const ownPro = cur.filter((d) => d._voice === friendVoice && sideFor(d) === 'pro');
        const landed = messages(ownPro).slice(0, 5).map((m) => quoteOf(m, 170));
        const praise = quotesFrom(curPub.filter((d) => sideFor(d) === 'pro'), 3, 200);

        /* Rising topic: what is building, with what the other side says on it. */
        const risingT = topics.filter((t) => t.n >= 15 && t.growth !== null && t.growth >= 25).sort((a, b) => b.growth - a.growth)[0];
        const rising = risingT ? {
            topic: risingT.topic, owner: TOPIC_OWNER[risingT.topic] || 'Department concerned',
            n: risingT.n, prev: risingT.prev, share_now: risingT.share_now, share_prev: risingT.share_prev,
            pro: risingT.pro, anti: risingT.anti, net: risingT.sided >= FLOOR.sided ? risingT.net : null,
            attack_lines: messages(attacks.filter((d) => d.analysis?.topic === risingT.topic)).slice(0, 2).map((m) => quoteOf(m, 200)),
            public_critics: quotesFrom(risingT.pub.filter((d) => sideFor(d) === 'anti'), 2, 200),
        } : null;

        /* Hotspots: who is behind the critical share in each district. */
        const hot = hotspots.map((h) => {
            const list = curPub.filter((d) => d.detected_location?.district === h.name && sideFor(d) === 'anti');
            const by = countBy(list, (d) => accountLabel(d).name);
            return { name: h.name, anti: h.anti, sided: h.sided, neg_share: h.neg_share,
                accounts: by.length, top_account: by[0] || null, quote: quotesFrom(list, 1, 200)[0] || null };
        });

        /* Mood by issue: each public post that took a side counted once, under its issue. */
        const issueMood = [...groups.values()].map((g) => ({ issue: g.label, kind: g.kind, pro: g.pro.length, anti: g.anti.length,
            net: net(g.pro.length, g.anti.length) })).filter((g) => g.pro + g.anti >= 8).sort((a, b) => b.net - a.net);

        return { grievances, opposition, landed, praise, rising, hotspots: hot, issue_mood: issueMood };
    })();

    /* ── visual: the data behind the report's charts and maps ───────────
     *
     * Reviewers asked for a report a CMO reader can take in at a glance:
     * trends against the previous period, an issue tracker (who is behind each
     * issue, where, rising or easing), a district map, the CM's home
     * constituency, and the government's own accounts. Comparisons across
     * periods use ratios only (net, shares, engagement per post): collection
     * volume changed between the periods.
     */
    const visual = (() => {
        const DAY = 86400000;
        const bucketDays = days >= 28 ? 6 : days >= 14 ? 3 : 1;
        const nB = Math.max(1, Math.ceil(uniqDays.length / bucketDays));
        const bucketOf = (d, start) => Math.min(nB - 1, Math.max(0, Math.floor((new Date(d.post_date) - start) / (bucketDays * DAY))));
        const buckets = (list, start, end, who = subject) => {
            const b = Array.from({ length: nB }, (_, i) => ({ start: new Date(start.getTime() + i * bucketDays * DAY), n: 0, pro: 0, anti: 0 }));
            for (const d of list) {
                const k = bucketOf(d, start); b[k].n += 1;
                if (d._voice === 'organic') { const s = sideFor(d, who); if (s === 'pro') b[k].pro += 1; if (s === 'anti') b[k].anti += 1; }
            }
            return b.map((x, i) => ({
                from: istDay(x.start),
                to: istDay(new Date(i === nB - 1 ? end.getTime() : x.start.getTime() + bucketDays * DAY - 1000)),
                n: x.n, pro: x.pro, anti: x.anti, net: x.pro + x.anti >= FLOOR.sided ? net(x.pro, x.anti) : null,
            }));
        };
        const trend = { bucket_days: bucketDays, cur: buckets(cur, from, to), prev: buckets(prev, prevFrom, new Date(from.getTime() - 1)) };

        /* Leader against peers: mentions and public net, this period and the previous one. */
        const bench = subject ? [subject, ...peers.map((l) => ({ name: l.name, keys: l.keys, side: l.side === 'opposition' ? 'opposition' : 'ours' }))]
            .map((who, i) => {
                const list = i === 0 ? cur : curAll.filter((d) => [...who.keys].some((k) => d._keys.has(k)));
                const plist = i === 0 ? prev : prevAll.filter((d) => [...who.keys].some((k) => d._keys.has(k)));
                const t = tally(pub(list), who); const tp = tally(pub(plist), who);
                return { name: who.name, side: who.side, self: i === 0, mentions: list.length, pro: t.pro, anti: t.anti,
                    net: t.sided >= FLOOR.sided ? t.net : null, prev_net: tp.sided >= FLOOR.sided ? tp.net : null };
            }) : [];

        /* Who is talking about the subject: voice mix, this period vs previous (shares). */
        const VOICES = [['owned', 'Party / official'], ['organic', 'Public'], ['opposition', 'Opposition'], ['news', 'Media']];
        const mix = (list) => VOICES.map(([v, label]) => { const c = list.filter((d) => d._voice === v).length; return { voice: label, n: c, share: pct(c, list.length) }; });
        const voice_mix = { cur: mix(cur), prev: mix(prev) };

        /* Issue tracker: criticism of the subject grouped by issue, from the public, the other side and media. */
        const attackVoice = subject?.side === 'opposition' ? 'owned' : 'opposition';
        const voiceKey = (d) => (d._voice === 'organic' ? 'public' : d._voice === attackVoice ? 'opposition' : d._voice === 'news' ? 'media' : null);
        const groups = new Map();
        for (const d of cur) {
            const v = voiceKey(d); if (!v) continue;
            const s = sideFor(d);
            if (s !== 'anti' && !(s === 'pro' && v === 'public')) continue;
            const iss = issueOfPost(d); if (!iss) continue;
            if (!groups.has(iss.label)) groups.set(iss.label, { ...iss, anti: [], proPub: 0, antiPub: 0 });
            const g = groups.get(iss.label);
            if (s === 'anti') { g.anti.push(d); if (v === 'public') g.antiPub += 1; } else g.proPub += 1;
        }
        const half = Math.floor(nB / 2);
        const avg = (a) => { const v = a.filter((x) => x !== null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0; };
        const issues = [...groups.values()].filter((g) => g.anti.length >= 5).sort((a, b) => b.anti.length - a.anti.length).map((g) => {
            const by = { public: 0, opposition: 0, media: 0 };
            const critics = new Map();
            for (const d of g.anti) {
                by[voiceKey(d)] += 1;
                const k = accountKey(d);
                if (!critics.has(k)) critics.set(k, { name: accountLabel(d).name, voice: VOICE_LABEL[d._voice], n: 0 });
                critics.get(k).n += 1;
            }
            const ranked = [...critics.values()].sort((a, b) => b.n - a.n);
            const top3 = ranked.slice(0, 3).reduce((a, x) => a + x.n, 0);
            // Weekly share of all posts naming the subject, so a collection pause does not read as the issue easing.
            const wk = Array(nB).fill(0);
            for (const d of g.anti) wk[bucketOf(d, from)] += 1;
            const share = wk.map((c, i) => (trend.cur[i].n ? pct(c, trend.cur[i].n) : null));
            const early = avg(share.slice(0, half)); const late = avg(share.slice(nB - half));
            const pk = wk.indexOf(Math.max(...wk));
            // A wave that crested before the last block and has fallen to a quarter or less is over, not rising.
            const peaked = pk < nB - 1 && wk[pk] >= 5 && wk[nB - 1] <= wk[pk] * 0.25;
            const status = nB >= 4 && wk.slice(0, half).every((c) => c === 0) && !peaked ? 'New'
                : peaked ? 'Peaked'
                : late >= early * 1.5 && late - early >= 0.5 ? 'Rising' : late <= early / 1.5 && early - late >= 0.5 ? 'Easing' : 'Steady';
            return {
                peak: { from: trend.cur[pk]?.from || null, to: trend.cur[pk]?.to || null, n: wk[pk] }, last_n: wk[nB - 1],
                issue: g.label, kind: g.kind, owner: g.owner, critical: g.anti.length, by_voice: by,
                public_pro: g.proPub, public_anti: g.antiPub, net: g.proPub + g.antiPub >= FLOOR.sided ? net(g.proPub, g.antiPub) : null,
                accounts: critics.size, top_accounts: ranked.slice(0, 3), top3_posts: top3,
                concentrated: g.anti.length >= 6 && top3 / g.anti.length >= 0.6,
                weekly: wk, weekly_share: share, status,
                districts: countBy(g.anti.filter((d) => d.detected_location?.district), (d) => d.detected_location.district).slice(0, 3),
                engagement: g.anti.reduce((a, d) => a + d._eng, 0),
                quote: quotesFrom(g.anti, 1, 150)[0] || null,
            };
        })
            // An issue to track: public view not clearly favourable, or the other side attacking on it.
            .filter((x) => x.net === null || x.net < 50 || x.by_voice.opposition >= 3).slice(0, 6);

        /* Accounts behind the criticism, across all issues. */
        const allCrit = cur.filter((d) => voiceKey(d) && sideFor(d) === 'anti');
        const critMap = new Map();
        for (const d of allCrit) {
            const k = accountKey(d);
            if (!critMap.has(k)) critMap.set(k, { name: accountLabel(d).name, voice: VOICE_LABEL[d._voice], posts: 0, engagement: 0, issues: new Map() });
            const r = critMap.get(k); r.posts += 1; r.engagement += d._eng;
            const iss = issueOfPost(d)?.label; if (iss) r.issues.set(iss, (r.issues.get(iss) || 0) + 1);
        }
        const critics = [...critMap.values()].sort((a, b) => b.posts - a.posts || b.engagement - a.engagement).slice(0, 8)
            .map((r) => ({ name: r.name, voice: r.voice, posts: r.posts, engagement: r.engagement,
                issue: [...r.issues.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
                issue_n: [...r.issues.entries()].sort((a, b) => b[1] - a[1])[0]?.[1] || 0 }));

        /* Districts: every monitored post (not only those naming the subject), side relative to the government. */
        const board = [...groupBy(curAll, (d) => d.detected_location?.district).entries()].map(([name, list]) => {
            const t = tally(pub(list), null);
            const crit = list.filter((d) => ['organic', 'opposition', 'news'].includes(d._voice) && govSide(d) === 'anti');
            const issue = countBy(crit.filter((d) => issueOfPost(d)), (d) => issueOfPost(d).label)[0] || null;
            const critic = countBy(crit, (d) => accountLabel(d).name)[0] || null;
            return { name, n: list.length, pro: t.pro, anti: t.anti, sided: t.sided, net: t.sided >= FLOOR.sided ? t.net : null,
                critical: crit.length, issue, critic };
        }).sort((a, b) => b.n - a.n);
        const tagged = board.reduce((a, x) => a + x.n, 0);
        const districts = { tagged, total: curAll.length, board, map: stateDistrictMap(300) };

        /* Home ground: the subject's own district and constituency. */
        const home = subject?.district ? (() => {
            const dn = subject.district;
            const list = curAll.filter((d) => d.detected_location?.district === dn);
            const plist = prevAll.filter((d) => d.detected_location?.district === dn);
            if (!list.length) return null;
            const t = tally(pub(list), null); const tp = tally(pub(plist), null);
            const acKey = (d) => String(d.detected_location?.constituency || '').trim().toUpperCase() || null;
            const acs = [...groupBy(list, acKey).entries()].map(([name, l]) => {
                const x = tally(pub(l), null);
                return { name, n: l.length, pro: x.pro, anti: x.anti, net: x.sided >= FLOOR.sided ? x.net : null };
            }).sort((a, b) => b.n - a.n);
            const topicRows = [...groupBy(list, (d) => (d.analysis?.topic && d.analysis.topic !== 'None' ? d.analysis.topic : null)).entries()]
                .map(([name, l]) => { const x = tally(pub(l), null); return { name, n: l.length, pro: x.pro, anti: x.anti, net: x.sided >= FLOOR.sided ? x.net : null }; })
                .sort((a, b) => b.n - a.n).slice(0, 6);
            const crit = list.filter((d) => ['organic', 'opposition', 'news'].includes(d._voice) && govSide(d) === 'anti');
            const own = String(subject.constituency || '').toUpperCase();
            return {
                district: dn, constituency: subject.constituency || null,
                n: list.length, constituency_n: own ? list.filter((d) => acKey(d) === own).length : null,
                naming: list.filter(subject.match).length,
                pro: t.pro, anti: t.anti, sided: t.sided, net: t.sided >= FLOOR.sided ? t.net : null,
                prev_net: tp.sided >= FLOOR.sided ? tp.net : null, prev_sided: tp.sided,
                acs, topics: topicRows, critical: crit.length,
                issues: countBy(crit.filter((d) => issueOfPost(d)), (d) => issueOfPost(d).label).slice(0, 4),
                top_posts: messages(list).slice(0, 3).map((m) => ({ ...quoteOf(m, 140), side: govSide(m.top) })),
                critical_posts: quotesFrom(crit, 2, 160),
                map: districtAcMap(dn, 230),
            };
        })() : null;

        /* The government's own accounts: output and engagement per post, against the previous period. */
        const friendVoice = subject?.side === 'opposition' ? 'opposition' : 'owned';
        const acctStats = (list) => {
            const m = new Map();
            for (const d of list) {
                if (d._voice !== friendVoice) continue;
                const k = accountKey(d);
                if (!m.has(k)) m.set(k, { name: accountLabel(d).name, posts: 0, eng: 0, naming: 0 });
                const r = m.get(k); r.posts += 1; r.eng += d._eng; if (subject && subject.match(d)) r.naming += 1;
            }
            return m;
        };
        const oc = acctStats(curAll); const op = acctStats(prevAll);
        const official = [...oc.entries()].sort((a, b) => b[1].eng - a[1].eng).slice(0, 6).map(([k, r]) => {
            const p = op.get(k);
            return { name: r.name, posts: r.posts, engagement: r.eng, naming: r.naming,
                per_post: r.posts ? Math.round(r.eng / r.posts) : null,
                prev_per_post: p && p.posts >= 5 ? Math.round(p.eng / p.posts) : null, prev_posts: p ? p.posts : 0 };
        });

        /* The other side's attack accounts. */
        const attacks = cur.filter((d) => d._voice === attackVoice && sideFor(d) === 'anti');
        const attackers = [...groupBy(attacks, (d) => accountLabel(d).name).entries()]
            .map(([name, l]) => ({ name, posts: l.length, engagement: l.reduce((a, d) => a + d._eng, 0) }))
            .sort((a, b) => b.posts - a.posts || b.engagement - a.engagement).slice(0, 6);

        return { trend, bench, voice_mix, issues, critics, districts, home, official, attackers };
    })();

    /* ── news watch: offline developments, from all headlines in the window ── */
    const headlineOf = (a) => String(a.title || a.title_english || '').replace(/\s+/g, ' ').trim();
    const newsWatch = NEWS_WATCH.map((w) => {
        const list = articles.filter((a) => w.rx.test(`${a.title || ''} ${a.title_english || ''}`))
            .sort((a, b) => new Date(b.published_date) - new Date(a.published_date));
        if (!list.length) return null;
        const dates = list.map((a) => new Date(a.published_date).getTime()).filter((x) => !Number.isNaN(x));
        const lt = headlineOf(list[0]);
        const status = /आदेश|अधिसूचना|ఉత్తర్వు|జీవో|నోటిఫికేషన్|\border\b|\bG\.?O\.?\b|notification/i.test(lt)
            ? (/विरोध|जला|आंदोलन|हड़ताल|నిరసన|ఆందోళన|సమ్మె|protest|strike/i.test(lt) ? 'Order issued; still contested' : 'Order issued') : 'Open';
        return { key: w.key, label: w.label, issue: w.issue || null, group: w.group, owner: w.owner || null, n: list.length, status,
            critical: list.filter((a) => ANTI.has(a.political_stance)).length,
            first: dates.length ? istDay(new Date(Math.min(...dates))) : null, last: dates.length ? istDay(new Date(Math.max(...dates))) : null,
            latest: list.slice(0, 2).map((a) => ({ title: clip(headlineOf(a), 150), source: a.source_name || null, date: a.published_date })) };
    }).filter(Boolean);

    /* Home constituency in the news: headlines naming it (English or Telugu name). */
    if (visual.home && subject?.constituency) {
        const master = await scopedCollection(db, 'constituencymasters')
            .findOne({ ac_key: String(subject.constituency).toLowerCase() }).catch(() => null);
        const names = [subject.constituency, ...(master?.mandals || []).flatMap((m) => [m.name, ...(m.aliases || [])])]
            .map((x) => String(x || '').trim()).filter((x) => x.length >= 4);
        const rx = new RegExp(names.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
        const list = articles.filter((a) => rx.test(`${a.title || ''} ${a.title_english || ''}`))
            .sort((a, b) => new Date(b.published_date) - new Date(a.published_date));
        visual.home.news = { n: list.length, pro: list.filter((a) => PRO.has(a.political_stance)).length,
            anti: list.filter((a) => ANTI.has(a.political_stance)).length,
            latest: list.slice(0, 6).map((a) => ({ title: clip(headlineOf(a), 150), source: a.source_name || null, date: a.published_date,
                side: PRO.has(a.political_stance) ? 'pro' : ANTI.has(a.political_stance) ? 'anti' : 'other' })) };
        visual.home.mla = master?.mla_name || null;
        visual.home.lok_sabha = master?.lok_sabha || null;
    }

    /* ═════════ politician-only blocks ═════════ */
    let politician = null;
    if (type === 'politician' && subject) {
        const P = T.pub;
        const prevP = T.prevPub;
        const leaning = P.net === null ? null : P.net >= 20 ? 'Favourable' : P.net <= -20 ? 'Unfavourable' : 'Mixed';
        const direction = P.net === null || prevP.net === null || prevP.sided < FLOOR.sided ? null
            : P.net - prevP.net >= 5 ? 'improving' : P.net - prevP.net <= -5 ? 'declining' : 'stable';

        /** Strongest positive and negative themes — two different topics where possible. */
        const themesOf = (list) => {
            const pos = list.filter((x) => x.pro >= 3).sort((a, b) => b.pro - a.pro)[0]?.topic || null;
            const negs = list.filter((x) => x.anti >= 3).sort((a, b) => b.anti - a.anti);
            const neg = (negs.find((x) => x.topic !== pos) || negs[0])?.topic || null;
            return { top_positive: pos, top_negative: neg };
        };
        const peerStats = peers.map((l) => {
            const who = { name: l.name, keys: l.keys, side: l.side === 'opposition' ? 'opposition' : 'ours' };
            const list = curAll.filter((d) => [...l.keys].some((k) => d._keys.has(k)));
            const pl = pub(list); const t = tally(pl, who);
            const tps = topicStats(list, []).map((x) => {
                let pro = 0; let anti = 0;
                for (const d of x.pub) { const s = sideFor(d, who); if (s === 'pro') pro += 1; if (s === 'anti') anti += 1; }
                return { topic: x.topic, pro, anti };
            });
            return {
                name: l.name, party: l.party, side: who.side, mentions: list.length,
                net: t.sided >= FLOOR.sided ? t.net : null, pos_pct: t.pos_pct, neg_pct: t.neg_pct, neu_pct: t.neu_pct,
                eng_per_post: list.length ? Math.round(list.reduce((a, d) => a + d._eng, 0) / list.length) : null,
                ...themesOf(tps),
            };
        });
        const subjTopics = topics;
        const self = {
            name: subject.name, party: subject.party, side: subject.side, mentions: cur.length,
            net: P.sided >= FLOOR.sided ? P.net : null, pos_pct: P.pos_pct, neg_pct: P.neg_pct, neu_pct: P.neu_pct,
            eng_per_post: cur.length ? Math.round(T.all.eng / cur.length) : null,
            ...themesOf(subjTopics),
        };
        const benchTotal = [self, ...peerStats].reduce((a, x) => a + x.mentions, 0);
        const bench = [self, ...peerStats].map((x) => ({ ...x, sov: pct(x.mentions, benchTotal) }));
        const avg = (k) => {
            const vals = peerStats.map((x) => x[k]).filter((v) => v !== null && v !== undefined);
            return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
        };
        const prevEngPost = prev.length ? Math.round(T.prevAll.eng / prev.length) : null;
        const sentScore = [
            { label: 'Net sentiment (positive − negative)', cur: self.net, prev: prevP.sided >= FLOOR.sided ? prevP.net : null, kind: 'pts', peer: avg('net') },
            { label: 'Positive share', cur: P.pos_pct, prev: prevP.pos_pct, kind: 'pts', peer: avg('pos_pct'), unit: '%', count: { n: P.pro }, prev_count: { n: prevP.pro } },
            { label: 'Neutral share', cur: P.neu_pct, prev: prevP.neu_pct, kind: 'pts', peer: avg('neu_pct'), unit: '%', count: { n: P.neutral }, prev_count: { n: prevP.neutral } },
            { label: 'Negative share', cur: P.neg_pct, prev: prevP.neg_pct, kind: 'pts', peer: avg('neg_pct'), unit: '%', count: { n: P.anti }, prev_count: { n: prevP.anti } },
            { label: 'Total mentions', cur: cur.length, prev: prev.length, kind: 'pct', peer: avg('mentions') },
            ...(peers.length ? [{ label: 'Share of voice among peers', cur: bench[0].sov, prev: sov.prev, kind: 'pts', peer: null, unit: '%', count: { n: bench[0].mentions }, prev_count: sov.prev_count } ] : []),
            { label: 'Engagement per post', cur: self.eng_per_post, prev: prevEngPost, kind: 'pct', peer: avg('eng_per_post') },
            { label: 'Share of mentions from the public', cur: pct(curPub.length, cur.length), prev: pct(prevPub.length, prev.length), kind: 'pts', peer: null, unit: '%', count: { n: curPub.length }, prev_count: { n: prevPub.length } },
        ].map((r) => {
            const blocked = r.kind === 'pct' && !comparable;
            return { ...r, prev: blocked ? null : r.prev, not_comparable: blocked,
                delta: blocked || r.cur === null || r.prev === null || r.cur === undefined || r.prev === undefined ? null
                    : r.kind === 'pts' ? Math.round((r.cur - r.prev) * 10) / 10 : change(r.cur, r.prev) };
        });

        /* trend triggers: the days that moved sentiment most */
        const triggers = daily.filter((x) => x.pub_net !== null && P.net !== null)
            .map((x) => ({ ...x, shift: x.pub_net - P.net }))
            .sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift)).slice(0, 4)
            .sort((a, b) => a.day.localeCompare(b.day))
            .map((x) => {
                const list = (byDay.get(x.day) || []).filter((d) => d._voice === 'organic');
                const want = x.shift < 0 ? 'anti' : 'pro';
                const top = topPostOf(list.filter((d) => sideFor(d) === want)) || topPostOf(list);
                return { day: x.day, n: x.n, shift: x.shift, trigger: postCard(top) };
            });

        /* drivers */
        const exampleOf = (t, side) => {
            const d = topPostOf(t.pub.filter((x) => sideFor(x) === side));
            return d ? clip(textOf(d), 150) : null;
        };
        const posDrivers = subjTopics.filter((t) => t.pro >= 3).sort((a, b) => b.pro - a.pro).slice(0, 4)
            .map((t) => ({ topic: t.topic, n: t.n, pct: pct(t.pro, t.pro + t.anti + t.neutral), count: t.pro, example: exampleOf(t, 'pro') }));
        const negDrivers = subjTopics.filter((t) => t.anti >= 3).sort((a, b) => b.anti - a.anti).slice(0, 4)
            .map((t) => ({ topic: t.topic, n: t.n, pct: pct(t.anti, t.pro + t.anti + t.neutral), count: t.anti, example: exampleOf(t, 'anti') }));
        const issueMap = subjTopics.filter((t) => t.pro + t.anti + t.neutral >= 5).slice(0, 9)
            .map((t) => ({ topic: t.topic, pro: t.pro, neutral: t.neutral, anti: t.anti, net: t.sided >= FLOOR.sided ? t.net : null }));

        /* emotion (public posts) */
        const withEmotion = curPub.filter((d) => emotionGroupOf(d));
        const emotions = withEmotion.length >= 20 ? EMOTION_GROUPS.map((g) => {
            const list = withEmotion.filter((d) => emotionGroupOf(d) === g.key);
            const themes = [...groupBy(list, (d) => (d.analysis?.topic && d.analysis.topic !== 'None' ? d.analysis.topic : null)).entries()]
                .sort((a, b) => b[1].length - a[1].length).slice(0, 2).map(([k]) => k);
            return { label: g.label, n: list.length, share: pct(list.length, withEmotion.length), themes };
        }).filter((e) => e.n > 0) : null;

        /* voice groups */
        const influencerKeys = new Set(topPublic.slice(0, 10).filter((a) => a.engagement > 0).map((a) => nameKey(a.name) || a.handle));
        const isInfluencer = (d) => d._voice === 'organic' && influencerKeys.has(nameKey(accountLabel(d).name) || accountLabel(d).handle);
        const groups = [
            { label: 'Party / official accounts', test: (d) => d._voice === 'owned' },
            { label: 'Opposition accounts', test: (d) => d._voice === 'opposition' },
            { label: 'Media', test: (d) => d._voice === 'news' },
            { label: 'Most-engaged public accounts', test: isInfluencer },
            { label: 'General public', test: (d) => d._voice === 'organic' && !isInfluencer(d) },
        ].map((g) => {
            const list = cur.filter(g.test); const t = tally(list);
            const top = accountStats(list).sort((a, b) => b.engagement - a.engagement || b.posts - a.posts).slice(0, 3);
            return { label: g.label, n: list.length, share: pct(list.length, cur.length),
                sentiment: t.sided >= FLOOR.sided ? (t.net >= 20 ? 'Positive' : t.net <= -20 ? 'Negative' : 'Mixed') : '—',
                accounts: top.map((a) => a.handle || a.name) };
        }).filter((g) => g.n > 0);

        /* top posts */
        const topBy = (side) => postCard(topPostOf(curPub.filter((d) => sideFor(d) === side)));
        const topPosts = [
            { rank: 'Most positive', post: topBy('pro') },
            { rank: 'Most negative', post: topBy('anti') },
            { rank: 'Most viral', post: postCard(topPostOf(cur)) },
        ].filter((x) => x.post);

        politician = {
            leaning, direction, scorecard: sentScore, triggers, drivers: { positive: posDrivers, negative: negDrivers },
            issue_map: issueMap, emotions, emotion_base: withEmotion.length, groups, benchmark: bench,
            top_posts: topPosts,
        };
    }

    return {
        type,
        state: stateName,
        party: OURS?.name || null,
        generated_at: new Date().toISOString(),
        data_as_of: asOf.toISOString(),
        window: { from: from.toISOString(), to: to.toISOString(), days, prev_from: prevFrom.toISOString() },
        leader: subject?.name || null,
        subject: subject ? { name: subject.name, role: subject.role, party: subject.party, constituency: subject.constituency, district: subject.district, side: subject.side } : null,
        peers: peers.map((l) => l.name),
        ...(() => {
            const b = visual.trend.cur; const last = b[b.length - 1];
            const earlier = b.slice(0, -1).map((x) => x.net).filter((x) => x !== null);
            const slide = status === 'Stable' && last && last.net !== null && last.pro + last.anti >= 30 && earlier.length
                && Math.max(...earlier) - last.net >= 30 && T.pub.net !== null && T.pub.net - last.net >= 15;
            return slide
                ? { status: 'Rising concern', status_reason: `Public sentiment slipped in the last ${b.length > 1 ? visual.trend.bucket_days : 1} days: net ${last.net > 0 ? '+' : ''}${last.net} (${humanDay(last.from)}–${humanDay(last.to)}) against ${Math.max(...earlier) > 0 ? '+' : ''}${Math.max(...earlier)} earlier in the period.` }
                : { status, status_reason: statusReason };
        })(),
        totals: {
            mentions: T.all.n, prev_mentions: T.prevAll.n, change: change(T.all.n, T.prevAll.n),
            public: curPub.length, public_net: T.pub.sided >= FLOOR.sided ? T.pub.net : null,
            prev_public_net: T.prevPub.sided >= FLOOR.sided ? T.prevPub.net : null,
            public_sided: T.pub.sided, pro: T.pub.pro, anti: T.pub.anti, neg_share: T.pub.neg_share, prev_neg_share: T.prevPub.neg_share,
            engagement: T.all.eng,
        },
        scorecard,
        daily, peaks, avg_per_day: Math.round(avgPerDay * 10) / 10,
        developments: developments.slice(0, 5),
        topics: topics.slice(0, 8).map(({ pub: _p, ...t }) => ({ ...t, share: pct(t.n, cur.length) })),
        topic_base: { classified: topicVolume, mentions: cur.length },
        hashtags,
        accounts: {
            public: topPublic.slice(0, 6), official: topOfficial.slice(0, 5), opposition: topOpposition.slice(0, 4),
            new_voices: newVoices, concentration,
        },
        geography: { tagged_pct: pct(districtTagged, cur.length), tagged_n: districtTagged, total: cur.length, districts: districts.slice(0, 6), hotspots },
        platforms, languages,
        news,
        themes, collection,
        flagged: { total: flagged.length, critical: flagged.filter((d) => CRITICAL_INTENTS.has(intentOf(d))).length, evidence: flaggedEvidence },
        risks: risks.slice(0, 6).map(({ weight: _w, ...r }) => r),
        opportunities,
        method: {
            keywords: keywordCount, sources: sourceCount,
            platforms: platforms.map((p) => p.name).concat(news ? ['News intelligence'] : []),
            languages: languages.map((l) => l.name),
        },
        story,
        visual,
        news_watch: newsWatch,
        goodwill, schemes,
        politician,
    };
};

module.exports = { buildPoliticalReport, voiceOf };
