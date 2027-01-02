/**
 * eventNarrativeService — data for the Narrative Brief of one event, in the same form as the
 * party-wide Narrative Brief: positive and negative instances, each with its evidence.
 *
 *   positive  = stance pro_target   (direct support or praise for the party)
 *   negative  = stance anti_target  (direct criticism of the party)
 * Neutral reports are counted beside the instance they belong to, never as support or criticism.
 *
 * Every number is a count of the event's own posts, replies and headlines, made when the report
 * is exported. What a post is about comes from the hand review (`event_subjects` on the post), else
 * from the subject's `match` rule, else from the stored topic or the name most posts share.
 *
 * Event.narrative (optional, written after a hand review) holds the reading of the event: subjects,
 * findings, known facts and next steps. Without it the report is built from the posts alone.
 * `live` / `about_live` is the wording with placeholders; `text` / `about` the same with the figures of that day,
 * for app versions that do not know the placeholder. The reading is dated. Its figures are filled in live, a sentence whose `when` no longer holds is dropped,
 * and everything that came after it is reported separately (`since`), so an old reading never passes for today's.
 * Page layout: utils/eventNarrativeHtml.js.
 */
const mongoose = require('mongoose');
const Content = require('../models/Content');
const Comment = require('../models/Comment');
const Analysis = require('../models/Analysis');
const { scopedCollection } = require('../utils/verticalScope');
const { runWithVerticals } = require('../config/verticals');
const { ALL_LEADERS, OUR_PARTY } = require('../config/politicalData');
const { claimOf, isClean, isStatement } = require('./narrativeClaims');
const { matchAllRules, matchesAllWords } = require('./eventMonitorService');
const { textMatchesAnyKeyword } = require('./grievanceService');
const { voiceOf } = require('./politicalReportService');
const { placeBySimilarity } = require('./eventSubjects');

const MAX_POS = 8; const MAX_NEG = 8;
const DAY = 86400000;
const PLATFORM = { x: 'X', facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' };

const num = (v) => Number(v) || 0;
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const istDay = (d) => new Date(new Date(d).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const countBy = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (k != null) m.set(k, (m.get(k) || 0) + 1); } return m; };
const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || (String(a[0]) < String(b[0]) ? -1 : 1));
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

/* ── the English line that describes a post ───────────────────────────── */
const INDIC = /[\u0900-\u0DFF]/;
/** The moderation note the model writes: about safety, not about the post. */
const BOILERPLATE = /harmful|hate speech|\bthreats?\b.*\b(or|and)\b|misinformation|no clear target|no specific target|neutral (statement|announcement|discussion|activit)/i;
/** "The text criticizes X …" → "Criticizes X …" */
const plainReading = (s) => {
    const t = squash(s).replace(/^(the|this) (text|post|article|message|content|tweet|headline)( is)? /i, '').split(/(?<=[.!?]) /)[0];
    return t ? t[0].toUpperCase() + t.slice(1) : '';
};
const cleanPost = (s) => squash(String(s || '').replace(/https?:\/\/\S+/g, '').replace(/Media Count: \d+/g, '').replace(/(^|\s)RT @\w+:/g, ' ').replace(/[@#][\p{L}\p{M}\p{N}_]+/gu, ' ').replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')).replace(/^[\s.,:;|–-]+/, '');
const firstSentence = (s, max = 150) => {
    const t = cleanPost(s); const one = t.split(/(?<=[.!?।])\s/)[0];
    const c = one.length >= 25 ? one : t;
    return c.length <= max ? c : `${c.slice(0, max).replace(/\s+\S*$/, '')}…`;
};
const tidy = (s) => {
    const t = squash(s);
    return /[.!?…”"]$/.test(t) ? t : `${t}.`;
};

/* ── who is speaking ──────────────────────────────────────────────────── */
const GOV = /fact ?check.*gov|gov\.in|\bi ?& ?pr\b|ipr[_ ]|collector|devasthanam|దేవస్థానం/i;
const OPP = /ysrcp|ycp|ysj(agan|again)|ys ?jagan|sakshi|సాక్షి|వైసీపీ/i;
const OURS = /jsp|jana ?sena|janasena|jana ?sain|pspk|pawan|పవన్|జనసేన|జనసైని|power ?star|senani/i;
const MEDIA = /news|\btv\b|tv\d*$|^tv|\d+tv|media|telugu|times|\blive\b|feed|360|talks|today|bulletin|daily|digital|channel|politic|xpress|express|studio|waves|trends|cinejosh|updates|reports|bharatavarsha|kotla|paperboy|public ?vox|నౌ|వార్త/i;
/** media | public | jsp | gov | opp. `known` are the accounts checked by hand for this event. */
const speakerOf = ({ kind, handle, name }, known) => {
    if (kind === 'news') return 'media';
    const h = String(handle || '').replace(/^@/, '').toLowerCase();
    if (known[h]) return known[h];
    const both = `${handle || ''} ${name || ''}`;
    if (GOV.test(both)) return 'gov';
    if (OPP.test(both)) return 'opp';
    const v = voiceOf({ posted_by: { handle, display_name: name } });
    if (v === 'opposition') return 'opp';
    if (MEDIA.test(both)) return 'media';
    if (v === 'owned' || OURS.test(both)) return 'jsp';
    return v === 'news' ? 'media' : 'public';
};

/* ── load ─────────────────────────────────────────────────────────────── */
const cleanUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

const load = async (event) => {
    const since = event.start_date ? new Date(event.start_date) : null;
    const until = event.end_date ? new Date(event.end_date) : null;
    const window = { ...(since ? { $gte: since } : {}), ...(until ? { $lte: until } : {}) };
    const posts = await Content.find({ event_ids: event.id, ...(since || until ? { published_at: window } : {}) })
        .select('id platform content_url author author_handle text published_at engagement manual_review event_subjects').lean();
    const ids = posts.map((p) => p.id);
    const [analyses, replies, news] = await Promise.all([
        Analysis.find({ content_id: { $in: ids } }).select('content_id explanation llm_analysis.political_stance llm_analysis.stance llm_analysis.campaign_topic llm_analysis.grievance_type llm_analysis.political_reasoning llm_analysis.reasoning llm_analysis.english_translation llm_analysis.target_entity').lean(),
        Comment.find({ content_id: { $in: ids } }).select('id content_id comment_id text published_at author_channel_id author_display_name like_count manual_review event_subjects analysis.political_stance analysis.stance analysis.topic analysis.political_reasoning analysis.explanation analysis.target_entity analysis.llm_analysis.english_translation').lean(),
        since ? scopedCollection(mongoose.connection.db, 'newsarticles').find({ published_date: window }, {
            projection: { published_date: 1, source_name: 1, source_url: 1, title: 1, title_english: 1, summary: 1, political_stance: 1, sentiment_reasoning: 1, campaign_topic: 1, manual_review: 1, event_subjects: 1 },
        }).toArray() : [],
    ]);
    const rules = matchAllRules(event);
    const about = (t) => textMatchesAnyKeyword(t, event.keywords || []) || matchesAllWords(t, rules);
    return { posts, replies, analyses: new Map(analyses.map((a) => [a.content_id, a])), news: news.filter((n) => about(`${n.title || ''} ${n.title_english || ''} ${n.summary || ''}`)) };
};

const normalise = (event, { posts, replies, analyses, news }) => {
    const known = Object.fromEntries(Object.entries(event.narrative?.speakers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const items = [];
    const add = (x) => {
        const reading = BOILERPLATE.test(x.reading || '') ? '' : plainReading(x.reading);
        // The reviewer's own sentence; the model's moderation note is about safety, not about the post.
        const reviewed = [x.why, x.reading].map(squash).find((t) => t && !BOILERPLATE.test(t) && !/does not (contain|include|express)|no (clear|specific) target/i.test(t));
        const line = (x.reviewed ? reviewed || '' : reading).replace(/\bJanasena\b/g, 'Jana Sena');
        const english = INDIC.test(x.text) ? cleanPost(x.english) : cleanPost(x.text);
        items.push({ ...x, line: line || firstSentence(english), english, speaker: speakerOf(x, known),
            named: !!known[String(x.handle || '').replace(/^@/, '').toLowerCase()] || voiceOf({ posted_by: { handle: x.handle, display_name: x.name } }) !== 'organic' });
    };
    const subjectOf = (d) => d.event_subjects?.[event.id] || null;
    const savedAt = (d) => d._id?.getTimestamp?.() || null; // when the app collected it
    for (const p of posts) {
        const a = analyses.get(p.id)?.llm_analysis || {}; const e = p.engagement || {};
        add({ id: p.id, kind: 'post', day: istDay(p.published_at), at: new Date(p.published_at), platform: PLATFORM[p.platform] || 'Social', url: cleanUrl(p.content_url), handle: p.author_handle || '', name: p.author || '',
            text: squash(p.text), stance: a.political_stance || a.stance, topic: a.campaign_topic || a.grievance_type || '', reading: a.political_reasoning || a.reasoning || '', why: analyses.get(p.id)?.explanation, english: a.english_translation || '', target: a.target_entity || '',
            eng: num(e.likes) + num(e.retweets) + num(e.comments), views: num(e.views), reviewed: !!p.manual_review, subject: subjectOf(p), saved: savedAt(p) });
    }
    const byId = new Map(posts.map((p) => [p.id, p]));
    for (const r of replies) {
        const a = r.analysis || {}; const parent = byId.get(r.content_id);
        add({ id: r.id, kind: 'reply', day: istDay(r.published_at), at: new Date(r.published_at), platform: PLATFORM[parent?.platform] || 'Social',
            url: parent?.platform === 'x' ? `https://x.com/i/status/${r.comment_id}` : cleanUrl(parent?.content_url), handle: r.author_channel_id || '', name: r.author_display_name || '',
            text: squash(r.text), stance: a.political_stance || a.stance, topic: a.topic || '', reading: a.political_reasoning || '', why: a.explanation, english: a.llm_analysis?.english_translation || '', target: a.target_entity || '',
            eng: num(r.like_count), views: 0, reviewed: !!r.manual_review, subject: subjectOf(r), parent: r.content_id, saved: savedAt(r) });
    }
    for (const n of news) {
        const title = squash(n.title_english || n.title);
        add({ id: String(n._id), kind: 'news', day: istDay(n.published_date), at: new Date(n.published_date), platform: 'News', url: cleanUrl(n.source_url), handle: n.source_name || '', name: squash(n.source_name) || 'News site',
            text: squash(n.title), title: INDIC.test(title) ? '' : title, stance: n.political_stance, topic: n.campaign_topic || '', reading: n.sentiment_reasoning || '', why: n.manual_review?.why, english: title, target: '', eng: 0, views: 0, reviewed: !!n.manual_review, subject: subjectOf(n) });
    }
    return {
        items: items.filter((x) => x.stance && x.stance !== 'unrelated' && x.subject !== 'off'),
        waiting: items.filter((x) => !x.stance && x.subject !== 'off').length,
    };
};

/** Likes, shares and comments; a repost carries the original's figures, so the same wording counts once per platform. */
const interactionsOf = (list) => {
    const m = new Map();
    for (const x of list) {
        if (x.kind === 'news' || !x.eng) continue;
        const k = `${x.platform}|${cleanPost(x.text).toLowerCase().slice(0, 80) || x.id}`;
        m.set(k, Math.max(m.get(k) || 0, x.eng));
    }
    return [...m.values()].reduce((a, b) => a + b, 0);
};

/* The name that comes up most: a place, a person or an event. */
const NOT_A_FOCUS = new Set(['jana', 'sena', 'janasena', 'jsp', 'party', 'pawan', 'kalyan', 'deputy', 'chief', 'minister', 'mla', 'mlas', 'mp', 'mps', 'andhra', 'pradesh', 'telugu', 'tdp', 'bjp', 'ysrcp', 'ycp', 'x', 'facebook', 'youtube', 'the', 'new', 'year', 'rs', 'january', 'december', 'hindu', 'post', 'page', 'video', 'news', 'leader', 'leaders', 'sainiks', 'sainik', 'veera', 'mahilas', 'dr', 'zp', 'zptc', 'government', 'whip', 'state', 'viewer', 'supporter']);
const evidenceText = (x) => `${x.line} ${x.target || ''} ${x.title || ''}`;

const focusOf = (list, title) => {
    const names = new Map();
    for (const x of list) {
        const line = `${x.line} ${x.title || ''}`; const here = new Map();
        // A capital that only starts a sentence proves nothing, so the first word is skipped.
        for (const m of line.matchAll(/(?<=[a-z,;:’'”")] )[A-Z][a-zA-Z’'-]{2,}(?: [A-Z][a-zA-Z’'-]{2,}){0,2}/g)) {
            const words = m[0].replace(/['’]s?$/, '').split(' ').map((w) => w.replace(/['’]s?$/, ''));
            while (words.length && NOT_A_FOCUS.has(words[words.length - 1].toLowerCase())) words.pop();
            while (words.length && NOT_A_FOCUS.has(words[0].toLowerCase())) words.shift();
            if (words.length) here.set(words[words.length - 1], words.join(' '));
        }
        for (const [last, full] of here) { if (!names.has(last)) names.set(last, new Map()); const v = names.get(last); v.set(full, (v.get(full) || 0) + 1); }
    }
    let best = null;
    for (const [last, forms] of names) {
        if (title.toLowerCase().includes(last.toLowerCase())) continue;
        const rx = new RegExp(`\\b${last.replace(/[^\w-]/g, '')}\\b`);
        const n = list.filter((x) => rx.test(`${x.line} ${x.title || ''}`)).length;
        const usual = top(forms); const full = usual.find(([f, c]) => f.includes(' ') && c >= 2)?.[0] || usual[0][0];
        if (!best || n > best.n) best = { name: full, key: last, n };
    }
    return best && best.n >= 3 && best.n / list.length >= 0.15 ? best : null;
};

/** Party supporters and private people are not named; their post is linked. */
const isOrganisation = (x) => x.named || ['media', 'gov'].includes(x.speaker);
const whoLabel = (x) => {
    if (x.kind === 'news') return x.name;
    const on = x.kind === 'reply' ? `${x.platform} comment` : x.platform;
    const plain = squash(x.name).replace(/\s*\|.*$/, '').replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim();
    const latin = plain && !INDIC.test(plain) && !/^UC[\w-]{20}/.test(plain);
    const handle = x.platform === 'X' && x.handle ? `@${x.handle.replace(/^@/, '')}` : '';
    if (!isOrganisation(x)) return { jsp: `${on}, Jana Sena supporter`, opp: `${on}, YSRCP supporter` }[x.speaker] || (x.kind === 'reply' ? on : `${on} post`);
    const name = latin ? plain : handle;
    return name ? `${on}, ${name.length > 30 ? `${name.slice(0, 29).trim()}…` : name}` : `${on} page`;
};
/** The description under an example, without repeating who is speaking. */
const exampleText = (x) => {
    let t = tidy(x.kind === 'news' && x.title && x.title.length <= 95 ? x.title : x.line).replace(/\.$/, '');
    t = t.replace(/^(an? )?(public )?(user|supporter|poster|reply|commenter|writer|page|fan page|news page)( account| page)? (?=[a-z]+s\b)/i, '');
    const name = squash(x.name).split(' ').filter((w) => w.length >= 3);
    const m = t.match(/^((?:(?:[A-Z][\w.’'-]*|president|chief|leader|minister|spokesperson) ){1,6})(?:page |office )?(?=[a-z]{3,}s\b)/);
    if (x.kind !== 'news' && x.speaker !== 'public' && m && name.some((w) => m[1].toLowerCase().includes(w.toLowerCase()))) t = t.slice(m[0].length);
    t = t ? t[0].toUpperCase() + t.slice(1) : t;
    return t.length <= 100 ? t : `${t.slice(0, 97).replace(/\s+\S*$/, '')}…`;
};
const words = (s) => new Set(squash(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter((w) => w.length > 3));
const overlap = (a, b) => { const A = words(a); const B = words(b); let n = 0; for (const w of A) if (B.has(w)) n += 1; return n / Math.max(1, Math.min(A.size, B.size)); };

/** Words a client report should not carry, even as a rival's quote. */
const COARSE = /insult|abus|slur|crude|joker|clown|poison|swamp|traitor|slave|\bdogs?\b|thug|idiot|shameless|\brape|sexual|obscene|uneducated|\bsins?\b|separatist|killers?\b/i;

/** True for posts that mock a rival: they count as support, but are not for the party to repeat. */
const MOCKING = /defection|\bmock|taunt|laugh|teas(es|ing)|foolish|\bliar|game over|takedown/i;

const pickExamples = (list, focus, used, topic) => {
    const score = (x) => Math.log10(1 + x.eng) + (x.kind === 'news' ? 1.6 : 0) + (x.speaker === 'media' ? 0.4 : 0) + (x.reviewed ? 0.8 : 0) + (focus && evidenceText(x).includes(focus.key) ? 0.5 : 0) - (exampleText(x).length > 85 ? 0.8 : 0) - (exampleText(x).endsWith('…') ? 1.2 : 0) - (COARSE.test(x.line) ? 4 : 0) - (/^\w+ly |destroy/i.test(x.line) ? 2 : 0) - (topic.side === 'pos' && MOCKING.test(x.line) ? 2 : 0) + (!topic.why || topic.why.test(x.line) ? 1 : 0);
    const out = []; const by = new Set();
    for (const strict of [true, false]) {
        for (const x of [...list].filter((y) => y.line && y.url && !used.has(y.id)).sort((a, b) => score(b) - score(a))) {
            if (out.length >= 3) break;
            const acc = x.speaker === 'public' ? x.id : (x.name || x.handle).toLowerCase();
            if (out.includes(x) || by.has(acc) || out.some((o) => overlap(o.line, x.line) > 0.55)) continue;
            const person = topic.vary && x.line.match(topic.vary)?.[0].toLowerCase();
            if (strict && person && out.some((o) => o.line.toLowerCase().includes(person))) continue;
            if (strict && out.length && out.filter((o) => o.kind === x.kind && o.speaker === x.speaker).length >= 2) continue;
            out.push(x); by.add(acc); used.add(x.id);
        }
    }
    // The card holds about nine lines of examples.
    const lines = (x) => Math.ceil((whoLabel(x).length + 9 + exampleText(x).length) / (topic.side === 'pos' ? 47 : 39));
    while (out.length > 1 && out.reduce((s, x) => s + lines(x), 0) > 9) {
        const long = out.reduce((a, x) => (lines(x) > lines(a) ? x : a)); used.delete(long.id); out.splice(out.indexOf(long), 1);
    }
    return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
};

const VERB_FIRST = /^(Says|Said|Praises|Reports|Credits|Calls|Claims|Asks|Thanks|Shares|Shows|Accuses|Blames|Mocks|Attacks|Defends|Promotes|Welcomes|Warns|Tells|Criticises|Criticizes|Carries|Publicises|Questions|Supports|Backs|Hails|Alleges|Demands|Links|Lists|Presents|Congratulates|Celebrates|Quotes|Declares|Announces|Urges|Predicts|Condemns|Promises|Describes|Highlights|Applauds|Challenges|Argues|Notes|Enjoys|Salutes|Taunts|Laughs|Hopes|Wants|Agrees|Recalls|Compares|Invites|Points|Suggests|Posts|Repeats|Rejects|Wishes|Admires|Appreciates|Expresses|Celebrates|Backs|Urges|Cites|Raises|Accepts|Expects|Appeals|Seeks|Pledges|Honours|Thanked|Lauds|Adds|Uses|Objects|Complains|Doubts)\b/;
/** Two or three posts that speak for the group, in their own plain sentences. */
const describe = (list, examples, topic) => {
    const usable = list.filter((x) => x.line && (!topic.why || topic.why.test(x.line)) && !examples.includes(x) && x.line.length <= 130 && x.line.length >= 35 && !COARSE.test(x.line) && !/…$/.test(x.line) && !/^(User|Reply|Page|News that|Birthday)/.test(x.line));
    const freq = countBy(list.flatMap((x) => [...words(x.line)]), (w) => w);
    const typical = (x) => { const w = [...words(x.line)]; return w.length ? w.reduce((s, y) => s + (freq.get(y) || 0), 0) / w.length / list.length : 0; };
    const score = (x) => typical(x) * 4 + Math.log10(1 + x.eng) * 0.25 + (x.reviewed ? 0.6 : 0) + (VERB_FIRST.test(x.line) ? -0.3 : 0) + (x.speaker !== 'public' ? 0.3 : 0);
    const out = []; let len = 0;
    for (const x of usable.map((y) => [score(y), y]).sort((a, b) => b[0] - a[0]).map((y) => y[1])) {
        if (out.length >= 3) break;
        const person = topic.vary && x.line.match(topic.vary)?.[0].toLowerCase();
        if ((person && out.some((o) => o.toLowerCase().includes(person))) || /^\w+ly |^(An? )?([\w-]+ ){0,3}(slogan|poster|reel|video|clip|caption|graphic)\b.*ing\b/i.test(x.line) || (topic.side === 'pos' && MOCKING.test(x.line))) continue;
        let s = tidy(x.line);
        if (VERB_FIRST.test(s)) {
            const who = x.speaker === 'public' ? (out.some((o) => /^One post/.test(o)) ? 'Another' : 'One post') : x.kind === 'news' ? x.name : whoLabel(x).replace(/^[^,]+, /, '');
            if (/ (post|page)$/.test(who) && who !== 'One post') continue;
            if (who === 'Another' && out.some((o) => /^Another/.test(o))) continue;
            s = `${who} ${s[0].toLowerCase()}${s.slice(1)}`;
        }
        if (len + s.length > (topic.side === 'pos' ? 215 : 190) || out.some((o) => overlap(o, s) > 0.4) || examples.some((e) => overlap(e.line, s) > 0.5)) continue;
        out.push(s); len += s.length + 1;
    }
    if (out.length) return out.join(' ');
    // Few posts: say who raises it instead.
    const [side, n] = top(countBy(list, (x) => x.speaker))[0];
    const who = { jsp: 'the Jana Sena side', gov: 'the government', opp: 'the YSRCP side', media: 'news accounts', public: 'the public' }[side];
    const lead = examples.map(whoLabel).find((w) => /, /.test(w))?.replace(/^[^,]+, /, '');
    return `${n === list.length ? 'All' : `${n} of the ${list.length}`} items come from ${who}${lead ? `. The most seen one is from ${lead}` : ''}.`;
};

const spanOf = (list) => { const d = list.map((x) => x.day).sort(); return { from: d[0], to: d[d.length - 1] }; };

const shortDay = (d) => `${Number(d.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]}`;
const commas = (n) => Number(n).toLocaleString('en-IN');
const nameOf = (x) => { const w = whoLabel(x); return x.kind === 'news' ? w : /, /.test(w) ? w.replace(/^[^,]+, /, '') : ''; };
const onPlatform = (x) => (x.platform === 'Social' ? '' : ` on ${x.platform}`);
/** Who said it, where and when. */
const sourceLine = (x) => {
    const seen = x.eng >= 5 ? ` (${commas(x.eng)} interactions)` : '';
    if (x.kind === 'news') return `From ${nameOf(x)}, ${shortDay(x.day)}.`;
    return nameOf(x) ? `From ${nameOf(x)}${onPlatform(x)}, ${shortDay(x.day)}${seen}.` : `From a public ${x.platform} post, ${shortDay(x.day)}${seen}.`;
};
const mainPlatform = (list) => { const posts = list.filter((x) => x.kind !== 'news'); const [p, n] = top(countBy(posts, (x) => x.platform))[0] || []; return p ? { p, n, of: posts.length } : null; };

/** The clearest thing the party's side said: its own voices first, then what people saw most. */
const bestClaim = (list, taken, about = null) => {
    const rank = { jsp: 3, gov: 3, media: 1.5, public: 1 };
    const freq = countBy(list.flatMap((x) => [...words(x.line)]), (w) => w);
    let best = null;
    for (const x of list) {
        const text = x.url && x.line && !COARSE.test(x.line) && !MOCKING.test(x.line) && claimOf(tidy(x.line));
        if (!text || (about && !about.test(text)) || [...taken].some((o) => overlap(o, text) > 0.6)) continue;
        const w = [...words(text)]; const typical = w.reduce((s, y) => s + (freq.get(y) || 0), 0) / Math.max(1, w.length) / list.length;
        const score = (rank[x.speaker] || 0) + typical * 4 + Math.log10(1 + x.eng) * 0.4 + (x.reviewed ? 0.5 : 0) + (isStatement(text) ? 1.5 : text.length > 60 ? -2 : 0) - (text.length > 66 ? 0.7 : 0);
        if (!best || score > best.score) best = { x, text, score };
    }
    if (best) taken.add(best.text);
    return best;
};

/** Supporting items worth passing on, best first. */
const shareable = (list, minus = () => 0) => {
    const score = (x) => Math.log10(1 + x.eng) + (x.reviewed ? 1 : 0) + (x.speaker === 'jsp' ? 1 : 0) - (exampleText(x).length > 85 ? 1 : 0) - (MOCKING.test(x.line) ? 2 : 0) - (isClean(x.line) ? 0 : 3) - minus(x);
    return list.filter((x) => x.url && x.line && !COARSE.test(x.line)).map((x) => [score(x), x]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
};


/* ── instances ────────────────────────────────────────────────────────── */
const ICON = { pos: 'msg', neg: 'alert' };

/** Posts that no subject claims: grouped by their stored topic, then by the name most of them share. */
const otherSubjects = (left, floor, side, { least = floor, known = '' } = {}) => {
    const out = [];
    const byTopic = new Map();
    for (const x of left) { const k = squash(x.topic); if (k && !/elections? ?(&|and) ?politics|^other|^general|^politic|^normal/i.test(k)) byTopic.set(k, [...(byTopic.get(k) || []), x]); }
    for (const [k, list] of byTopic) {
        if (list.length < floor) continue;
        const words2 = k.replace(/\s*&\s*/g, ' and '); const title = words2[0] + words2.slice(1).toLowerCase();
        out.push({ topic: { side, icon: ICON[side], key: `topic:${k}`, title, short: title.toLowerCase() }, list });
    }
    let rest = left.filter((x) => !out.some((g) => g.list.includes(x)));
    for (let k = 0; k < 3; k += 1) {
        const f = focusOf(rest, known); // names in the event's own title say nothing new
        if (!f) break;
        const rx = new RegExp(`\\b${f.key.replace(/[^\w-]/g, '')}\\b`); const list = rest.filter((x) => rx.test(`${x.line} ${x.title || ''}`));
        if (list.length >= floor) out.push({ topic: { side, icon: ICON[side], key: `name:${f.key}`, title: `Posts that name ${f.name}`, short: f.name }, list });
        rest = rest.filter((x) => !list.includes(x));
    }
    if (rest.length >= least) out.push({ topic: { side, icon: ICON[side], key: 'rest', title: side === 'pos' ? 'General support' : 'General criticism', short: side === 'pos' ? 'general support' : 'general criticism' }, list: rest });
    return out;
};

const buildInstance = ({ topic, list }, side, used, neutral) => {
    const title = topic.title;
    const focus = focusOf(list, title);
    const examples = pickExamples(list, focus, used, topic);
    const days = top(countBy(list, (x) => x.day));
    const quiet = neutral.filter((x) => x.subject === topic.key);
    return {
        key: topic.key, side, icon: topic.icon || ICON[side], short: topic.short || title.toLowerCase(), title,
        items: list.length, posts: list.filter((x) => x.kind !== 'news').length, headlines: list.filter((x) => x.kind === 'news').length,
        accounts: new Set(list.map((x) => (x.handle || x.name).toLowerCase())).size, interactions: interactionsOf(list), views: list.reduce((n, x) => n + x.views, 0),
        speakers: Object.fromEntries(countBy(list, (x) => x.speaker)), public_n: list.filter((x) => x.speaker === 'public').length,
        span: spanOf(list), peak: days.length > 2 && days[0][1] >= 3 ? { day: days[0][0], n: days[0][1] } : null, focus: focus ? { name: focus.name, n: focus.n } : null,
        neutral: { items: quiet.length, views: quiet.reduce((n, x) => n + x.views, 0) },
        about: topic.about_live || topic.about || describe(list, examples, topic),
        examples: examples.map((x) => ({ day: x.day, who: whoLabel(x), text: exampleText(x), url: x.url, eng: x.eng })),
        ids: list.map((x) => x.id), topic, list,
    };
};

/** Message and next step: the reviewed wording when the event has it, else a real line from the posts. */
const adviseAll = (positive, negative, sup) => {
    const taken = new Set(); const passed = new Set();
    for (const i of positive) {
        const m = mainPlatform(i.list); const t = i.topic;
        const facts = m && m.of >= 3 ? `${m.n === m.of ? `All ${m.of}` : `${m.n} of the ${m.of}`} posts and replies are on ${m.p}.` : '';
        if (t.message) { i.message = t.message; i.message_kind = 'message'; i.how = [t.how, facts].filter(Boolean).join(' '); continue; }
        const c = bestClaim(i.list, taken);
        const shownHere = new Set(i.examples.map((e) => e.url));
        const lead = c?.x || shareable(i.list, (x) => (shownHere.has(x.url) ? 1 : 0) + (passed.has(x.id) ? 5 : 0))[0] || i.list[0];
        passed.add(lead.id);
        i.message = c ? c.text : exampleText(lead).replace(/\.$/, '');
        i.message_kind = c ? 'message' : 'post';
        i.how = [sourceLine(lead), facts].filter(Boolean).join(' ');
        i.source = { url: lead.url, day: lead.day };
    }
    for (const i of negative) {
        const t = i.topic; const m = mainPlatform(i.list);
        const opp = i.speakers.opp || 0; const pub = i.speakers.public || 0;
        const where = m && m.of >= 2 ? `${m.n === m.of ? `All ${m.of}` : `${m.n} of the ${m.of}`} critical posts and replies are on ${m.p}` : `${i.items} items raise it`;
        const by = opp >= pub ? (opp ? `the YSRCP side wrote ${opp}` : '') : `the public wrote ${pub}`;
        const facts = `${where}${by ? `; ${by} of the ${i.items} items` : ''}.`;
        if (t.turn) { i.turn = t.turn; i.reply = [t.reply, facts].filter(Boolean).join(' '); } else {
            const own = sup.filter((x) => x.subject && x.subject === t.answered_by);
            const c = own.length ? bestClaim(own, taken) : null; const p = positive[0];
            if (c) { i.turn = c.text; i.reply = `${sourceLine(c.x)} ${facts}`; i.source = { url: c.x.url, day: c.x.day }; } else if (p) { i.turn = `Talk about ${p.short} (${p.code})`; i.reply = `It has ${p.items} supporting items. ${facts}`; } else { i.turn = `One reply on ${i.short}`; i.reply = facts; }
        }
        const loud = [...i.list].sort((a, b) => b.eng - a.eng)[0];
        i.avoid = t.avoid || (loud?.eng >= 5
            ? `Do not share ${nameOf(loud) ? `${nameOf(loud)}’s ${loud.platform} post` : `the most seen ${loud.platform} post`} of ${shortDay(loud.day)}. It already has ${commas(loud.eng)} interactions.`
            : `Do not answer the ${i.items} items one by one. They come from ${i.accounts} accounts.`);
    }
};

/* ── the other panels ─────────────────────────────────────────────────── */
const trendOf = (sup, crit) => {
    const days = [...sup, ...crit].map((x) => x.day).sort();
    const t0 = Date.parse(`${days[0]}T00:00:00Z`); const span = Math.round((Date.parse(`${days[days.length - 1]}T00:00:00Z`) - t0) / DAY) + 1;
    const size = span <= 10 ? 1 : span <= 77 ? 7 : 14;
    const rows = Array.from({ length: Math.ceil(span / size) }, (_, i) => ({ from: new Date(t0 + i * size * DAY).toISOString().slice(0, 10), pos: 0, neg: 0 }));
    for (const [list, f] of [[sup, 'pos'], [crit, 'neg']]) for (const x of list) rows[Math.floor((Date.parse(`${x.day}T00:00:00Z`) - t0) / DAY / size)][f] += 1;
    return { size, rows };
};

const sidesBy = (sup, crit, key) => {
    const rows = new Map();
    for (const [list, f] of [[sup, 'pos'], [crit, 'neg']]) for (const x of list) { const k = key(x); if (!k) continue; if (!rows.has(k)) rows.set(k, { name: k, pos: 0, neg: 0 }); rows.get(k)[f] += 1; }
    return [...rows.values()].sort((a, b) => (b.pos + b.neg) - (a.pos + a.neg));
};

/** People named in the posts that took a side: the event's own list, else the app's roster of leaders. */
const leaderTable = (event, sup, crit) => {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const people = event.narrative?.people?.map((p) => ({ name: p.name, rx: new RegExp(p.match, 'i') }))
        || ALL_LEADERS.filter((l) => !l.derived).map((l) => ({ name: l.shortName || l.name, rx: new RegExp([l.name, ...(l.aliases || []), ...(l.native_aliases || [])].filter((a) => String(a).length >= 6).map(esc).join('|') || '(?!)', 'i') }));
    const names = (p, x) => p.rx.test(`${x.text} ${x.line} ${x.english}`);
    return people.map((p) => ({ name: p.name, pos: sup.filter((x) => names(p, x)).length, neg: crit.filter((x) => names(p, x)).length }))
        .filter((r) => r.pos + r.neg > 0).sort((a, b) => (b.pos + b.neg) - (a.pos + a.neg)).slice(0, 8);
};

const mostSeen = (items) => {
    const rows = new Map();
    for (const x of items) {
        if (x.kind !== 'post' || !x.views || !isOrganisation(x)) continue; // private people are not listed
        const k = (x.handle || x.name).toLowerCase(); if (!rows.has(k)) rows.set(k, { name: whoLabel(x).replace(/^[^,]+, /, ''), all: 0, views: 0, pos: 0, neg: 0 });
        const r = rows.get(k); r.all += 1; r.views += x.views; if (x.stance === 'pro_target') r.pos += 1; if (x.stance === 'anti_target') r.neg += 1;
    }
    return [...rows.values()].sort((a, b) => b.views - a.views).slice(0, 8);
};

/* ── what the numbers say ─────────────────────────────────────────────── */
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
/** Findings that follow from the counts alone; the reviewed findings of the event come first in the report. */
const numberFindings = ({ sup, crit, trend, negative, positive }) => {
    const out = [];
    const turned = trend.size === 1 && trend.rows.find((r, i) => i > 0 && r.neg > r.pos && trend.rows[i - 1].pos >= trend.rows[i - 1].neg);
    if (turned) { const before = trend.rows[trend.rows.indexOf(turned) - 1]; out.push({ title: `Opinion turned on ${shortDay(turned.from)}`, text: `${shortDay(before.from)} had ${before.pos} items for and ${before.neg} against. ${shortDay(turned.from)} had ${turned.pos} for and ${turned.neg} against.` }); }
    const loud = [...negative].sort((a, b) => b.views - a.views)[0];
    if (loud && loud.views) out.push({ title: `${loud.title} travels furthest`, text: `Its ${loud.items} critical items have ${commas(loud.views)} views, ${pct(loud.views, crit.reduce((n, x) => n + x.views, 0))}% of all views on criticism.` });
    const opp = crit.filter((x) => x.speaker === 'opp').length;
    if (crit.length >= 5) out.push({ title: opp * 2 >= crit.length ? 'The criticism is mostly organised' : 'The criticism is not only from rivals', text: `The YSRCP side wrote ${opp} of the ${crit.length} critical items (${pct(opp, crit.length)}%).` });
    if (positive[0]) out.push({ title: `${positive[0].title} brings the most goodwill`, text: `${positive[0].items} of the ${sup.length} supporting items are about it.` });
    return out;
};

/* ── what the reading does not know yet ───────────────────────────────── */
/** Wording shared by the most posts of a list: how many posts and how many accounts carry it. */
const copiedText = (list) => {
    const groups = new Map();
    for (const x of list) { const k = cleanPost(x.text).replace(/[^\p{L}\p{N}]/gu, '').toLowerCase().slice(0, 40); if (k.length >= 20) groups.set(k, [...(groups.get(k) || []), x]); }
    const most = [...groups.values()].sort((a, b) => b.length - a.length)[0] || [];
    return { posts: most.length, accounts: new Set(most.map((x) => (x.handle || x.name).toLowerCase())).size };
};

/** Posts that arrived, or were published, after the reading was written. */
const sinceReading = (reviewedAt, items, instances) => {
    if (!reviewedAt) return null;
    const at = new Date(reviewedAt); const list = items.filter((x) => x.at > at || x.saved > at || !x.reviewed);
    if (!list.length) return null;
    const ids = new Set(list.map((x) => x.id));
    return {
        n: list.length, pos: list.filter((x) => x.stance === 'pro_target').length, neg: list.filter((x) => x.stance === 'anti_target').length, neutral: list.filter((x) => x.stance === 'neutral').length,
        grew: instances.map((i) => ({ code: i.code, short: i.short, side: i.side, n: i.ids.filter((id) => ids.has(id)).length })).filter((g) => g.n).sort((a, b) => b.n - a.n).slice(0, 4),
        posts: list.filter((x) => x.url && x.line && !COARSE.test(x.line)).sort((a, b) => b.views - a.views || b.eng - a.eng).slice(0, 4)
            .map((x) => ({ day: x.day, who: whoLabel(x), text: exampleText(x), url: x.url, side: x.stance === 'pro_target' ? 'for' : x.stance === 'anti_target' ? 'against' : 'no side', read: x.reviewed })),
    };
};

/* ── the report ───────────────────────────────────────────────────────── */
const buildEventNarrative = (event) => runWithVerticals([event.data_vertical || event.vertical || 'cg'], async () => compose(event, await load(event)));

/** The report from loaded rows. Kept apart from the database so that it can be tested with any set of posts. */
const compose = (event, rows, now = new Date()) => {
    const { items, waiting } = normalise(event, rows);
    const sup = items.filter((x) => x.stance === 'pro_target'); const crit = items.filter((x) => x.stance === 'anti_target');
    const neutral = items.filter((x) => x.stance === 'neutral');
    if (sup.length + crit.length < 5) throw badRequest('This event has too few labelled posts that take a side. Collect more posts first.');

    const subjects = (event.narrative?.subjects || []).map((s) => ({ ...s, rx: s.match ? new RegExp(s.match, 'i') : null }));
    for (const x of items) if (!x.subject) x.subject = subjects.find((s) => s.rx && s.rx.test(`${x.text} ${x.line} ${x.english}`))?.key || null;
    placeBySimilarity(items, (key, stance) => {
        const s = subjects.find((y) => y.key === key);
        return !!s && (stance === 'pro_target' ? !!(s.pos && (s.title || s.pos.title)) : stance === 'anti_target' ? !!(s.neg && (s.title || s.neg.title)) : stance === 'neutral');
    });
    const floor = sup.length + crit.length >= 120 ? 3 : 2;
    const used = new Set(); // one post is quoted once in the report
    const strongest = (pool, max, side) => {
        const known = subjects.map((s) => ({ topic: { ...s, ...(s[side] || {}), side }, list: pool.filter((x) => x.subject === s.key) })).filter((g) => g.list.length >= floor && g.topic.title);
        const placed = new Set(known.flatMap((g) => g.list));
        return [...known, ...otherSubjects(pool.filter((x) => !placed.has(x)), Math.max(floor, 3), side, { least: subjects.length ? 6 : 3, known: `${event.name} ${event.location || ''}` })]
            .sort((a, b) => b.list.length - a.list.length).slice(0, max)
            .map((g, i) => ({ ...buildInstance(g, side, used, neutral), code: `${side === 'pos' ? 'P' : 'N'}${i + 1}` }));
    };
    const positive = strongest(sup, MAX_POS, 'pos');
    const negative = strongest(crit, MAX_NEG, 'neg');
    adviseAll(positive, negative, sup);

    const totals = {
        neutral_views: neutral.reduce((s, x) => s + x.views, 0), critic_views: crit.reduce((s, x) => s + x.views, 0), support_views: sup.reduce((s, x) => s + x.views, 0),
    };
    const byKey = Object.fromEntries([...positive, ...negative].map((i) => [`${i.key}:${i.side}`, i]));
    /**
     * In the reviewed text "{prasadam:neg}" becomes that instance's code, and "{prasadam:neg.items}",
     * ".views", ".accounts", ".neutral" (reports that take no side) or ".reach" (views of both) its current figure.
     * "{prasadam:neg.copies}" and ".copiers": posts that carry one same text, and their accounts.
     * "{day:2027-01-01}" becomes "87 items for and 15 against".
     */
    const figure = (k, f) => {
        if (k === 'total') return totals[f] ?? 0;
        const i = byKey[k]; if (!i) return 0;
        if (f === 'copies' || f === 'copiers') { const c = copiedText(i.list); return f === 'copies' ? c.posts : c.accounts; }
        return { items: i.items, views: i.views, accounts: i.accounts, neutral: i.neutral.items, reach: i.views + i.neutral.views }[f] ?? 0;
    };
    const onDay = (d) => `${sup.filter((x) => x.day === d).length} items for and ${crit.filter((x) => x.day === d).length} against`;
    const coded = (t) => String(t || '').replace(/\{day:(\d{4}-\d\d-\d\d)\}/g, (_, d) => onDay(d)).replace(/\{total\.(\w+)\}/g, (_, k) => commas(figure('total', k))).replace(/\{([\w-]+:(?:pos|neg))(?:\.(\w+))?\}/g, (_, k, f) => {
        if (!byKey[k]) return f ? '0' : '';
        return f ? commas(figure(k, f)) : byKey[k].code;
    }).replace(/(, )?\(\)/g, '').replace(/^, |, $/g, '');
    /** A sentence with `when: ['total.support_views', '>', 'total.critic_views']` stays only while that is true. */
    const holds = (r) => {
        if (!r.when) return true;
        const value = (v) => (typeof v === 'number' ? v : figure(...[v.slice(0, v.lastIndexOf('.')), v.slice(v.lastIndexOf('.') + 1)]));
        const [a, op, b] = r.when; return op === '>' ? value(a) > value(b) : op === '<' ? value(a) < value(b) : value(a) >= value(b);
    };
    const share = (list, ...sp) => pct(list.filter((x) => sp.includes(x.speaker)).length, list.length);
    const text = (rx) => items.some((x) => rx.test(x.text));
    const strip = ({ ids, topic, list, ...i }) => i;
    const trend = trendOf(sup, crit); const days = items.map((x) => x.day).sort();
    const n = event.narrative || {};
    const map = (list, ...keys) => (list || []).filter(holds).map((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, coded(k === 'text' && r.live ? r.live : r[k])])) }));
    for (const i of [...positive, ...negative]) for (const k of ['about', 'message', 'how', 'turn', 'reply', 'avoid']) if (i[k]) i[k] = coded(i[k]);
    const today = istDay(now); const last = trend.rows[trend.rows.length - 1];
    const standing = [`${commas(sup.length)} items support ${OUR_PARTY.full_name.replace(/ Party$/, '')} and ${commas(crit.length)} criticise it.`,
        negative[0] && `The biggest complaint is ${negative[0].short} (${negative[0].code}), with ${negative[0].items} items.`,
        trend.size === 1 && trend.rows.length > 1 && `The latest day, ${shortDay(last.from)}, had ${last.pos} for and ${last.neg} against.`].filter(Boolean).join(' ');
    const unread = items.filter((x) => !x.reviewed).length;
    return {
        event: { name: event.name, title: n.title || event.name, insight: n.insight || '', location: event.location || '' },
        party: { name: OUR_PARTY.full_name, short: OUR_PARTY.name },
        period: { from: days[0], to: days[days.length - 1] },
        generated_at: now.toISOString(),
        totals: {
            posts: items.filter((x) => x.kind === 'post').length, replies: items.filter((x) => x.kind === 'reply').length, headlines: items.filter((x) => x.kind === 'news').length,
            languages: [text(/[\u0C00-\u0C7F]/) && 'Telugu', text(/[\u0900-\u097F]/) && 'Hindi', text(/[a-z]{4}/i) && 'English'].filter(Boolean),
            supporting: sup.length, criticising: crit.length, neutral: neutral.length,
            support_interactions: interactionsOf(sup), ...totals,
            positive_accounts: new Set(sup.map((x) => (x.handle || x.name).toLowerCase())).size, negative_rival_share: share(crit, 'opp'),
            support_share: { party: share(sup, 'jsp', 'gov'), public: share(sup, 'public'), media: share(sup, 'media') },
        },
        positive: positive.map(strip), negative: negative.map(strip),
        // Counted in the totals, but on no card: too few on their subject.
        loose: { pos: sup.length - positive.reduce((k, i) => k + i.items, 0), neg: crit.length - negative.reduce((k, i) => k + i.items, 0) },
        voices: ['media', 'public', 'jsp', 'gov', 'opp'].map((k) => ({ key: k, pos: sup.filter((x) => x.speaker === k).length, neg: crit.filter((x) => x.speaker === k).length })).filter((v) => v.pos + v.neg),
        trend, platforms: sidesBy(sup, crit, (x) => x.platform), leaders: leaderTable(event, sup, crit), seen: mostSeen(items),
        verdict: coded(n.verdict), findings: [...map(n.findings, 'text'), ...(n.findings ? [] : numberFindings({ sup, crit, trend, negative, positive }))],
        timeline: n.timeline || [], facts: map(n.facts, 'text'), actions: map(n.actions, 'what', 'code').map((a) => ({ ...a, passed: !!a.due && a.due < today })), watch: n.watch || [],
        confirm: n.confirm || [], checked: n.checked || '', reviewed_at: n.reviewed_at || null, standing, since: sinceReading(n.reviewed_at, items, [...positive, ...negative]),
        // A draft until four items in five have been reviewed.
        review: { unchecked: unread, waiting, of: items.length, draft: unread > items.length * 0.2 },
    };
};

module.exports = { buildEventNarrative, compose, load };
