#!/usr/bin/env node
/**
 * collect_focus_leaders.js — balanced collection for the 10 focus leaders
 * (user decision, 10 Dec 2026), for MANUAL REVIEW (no LLM).
 * ─────────────────────────────────────────────────────────────────────
 * Goal: the same amount of data for every focus leader, not 500 posts for
 * Pawan Kalyan and 3 for an MLA. Each leader has a target TOTAL (posts that
 * name them, tag them or name their seat — leaderMentionService, the same
 * association the dashboard, profile and constituency pages use; a leader's
 * own posts do not count). The thinnest leader is always fetched next, one
 * unit at a time: the public X replies under their recent tweets, one of their
 * Facebook Mentions pages, or one of their keywords, until every leader
 * reaches the target or runs out of units.
 * A leader already at or above the target (Pawan Kalyan) is skipped.
 *
 * Runs the normal ingesters — the same code the scheduler runs — inside
 * llmProvider.withCollectOnly(): every post is fetched, de-duplicated,
 * keyword-gated and location-mapped as usual, but its analysis is left
 * `pending` for hand review (scripts/review_tools).
 *
 * ⚠ STOP THE JSP BACKEND BEFORE RUNNING THIS AND UNTIL THE REVIEW IS APPLIED:
 *   its retry loop would send every `pending` post to the model.
 *
 *   node scripts/collect_focus_leaders.js --dry-run          current totals + plan, fetch nothing
 *   node scripts/collect_focus_leaders.js                    target 60 per leader: X replies + Facebook
 *   node scripts/collect_focus_leaders.js --target 100
 *   node scripts/collect_focus_leaders.js --platform all     also X / YouTube / Instagram keyword search
 *   node scripts/collect_focus_leaders.js --leaders mla-nellimarla,mla-avanigadda
 *   node scripts/collect_focus_leaders.js --only x               only the X replies (or fb / keywords)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const argv = process.argv.slice(2);
const val = (f, d) => { const i = argv.indexOf(`--${f}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DRY = argv.includes('--dry-run');
const TARGET = Number(val('target', '60')) || 60;
// Facebook by default: X keyword search is switched off at the provider
// (503 since 9 Dec 2026) and YouTube search is over quota (429).
const PLATFORM = val('platform', 'facebook');
const ONLY_LEADERS = (val('leaders', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
// X: keyword search and @-mention search are off at the provider, but a
// leader's timeline and the replies under a tweet still work. So each leader
// with an X handle gets one unit: the public replies under their most-replied
// recent ORIGINAL tweets (no retweets, no replies inside other threads).
const X_TWEETS = Number(val('x-tweets', '8')) || 8;
// Only tweets from the last X_DAYS: the most-replied tweets on a timeline are
// often months old (birthday posts), and their replies are greetings.
const X_DAYS = Number(val('x-days', '30')) || 30;
// --only x | fb | keywords: run just that kind of unit (e.g. re-run only the X
// replies after a Facebook pass, without repeating the Facebook calls).
const UNITS = val('only', null);

/**
 * The 10 focus leaders. `seat` is the leaderMentionService seat key; keywords
 * are the active keywords (src/data/active_keywords.json) that name this
 * leader or their seat, most specific first; `fb` are their Facebook Mentions
 * pages (numeric ids, as stored in grievancesources).
 */
const LEADERS = [
    { key: 'pawan-kalyan', name: 'Pawan Kalyan', seat: 'pithapuram', fb: ['100044434506290', '61561910614984'], x: ['PawanKalyan', 'APDeputyCMO'],
        keywords: ['Pithapuram MLA', 'పిఠాపురం ఎమ్మెల్యే', 'Pawan Kalyan', 'పవన్ కళ్యాణ్', 'Deputy CM Pawan Kalyan', 'డిప్యూటీ సీఎం పవన్'] },
    { key: 'nadendla-manohar', name: 'Nadendla Manohar', seat: 'tenali', fb: ['100044426598767'], x: ['mnadendla'],
        keywords: ['Nadendla Manohar', 'నాదెండ్ల మనోహర్', 'Tenali MLA', 'తెనాలి ఎమ్మెల్యే'] },
    { key: 'kandula-durgesh', name: 'Kandula Durgesh', seat: 'nidadavole', fb: ['100044236703479'], x: ['kanduladurgesh'],
        keywords: ['Kandula Durgesh', 'కందుల దుర్గేష్', 'Nidadavole MLA', 'నిడదవోలు ఎమ్మెల్యే'] },
    { key: 'mla-yelamanchili', name: 'Sundarapu Vijay Kumar', seat: 'elamanchili', fb: ['100070830520324'], x: ['vijaysundarapu'],
        keywords: ['Sundarapu Vijay Kumar', 'సుందరపు విజయ్ కుమార్', 'Elamanchili MLA', 'Yelamanchili MLA', 'ఎలమంచిలి ఎమ్మెల్యే', 'యలమంచిలి ఎమ్మెల్యే'] },
    { key: 'mla-tadepalligudem', name: 'Bolisetti Srinivas', seat: 'tadepalligudem', fb: ['100051055316843'], x: ['BolisettiSrinu'],
        keywords: ['Bolisetti Srinivas', 'Bolisetti Srinu', 'బొలిశెట్టి శ్రీనివాస్', 'బొలిశెట్టి శ్రీను', 'Tadepalligudem MLA', 'తాడేపల్లిగూడెం ఎమ్మెల్యే'] },
    { key: 'mla-kakinada-rural', name: 'Pantham Nanaji', seat: 'kakinadarural', fb: ['100044776536700'], x: ['pantham_nanaji'],
        keywords: ['Pantham Nanaji', 'పంతం నానాజీ', 'Kakinada Rural MLA', 'కాకినాడ రూరల్ ఎమ్మెల్యే'] },
    { key: 'mla-nellimarla', name: 'Lokam Naga Madhavi', seat: 'nellimarla', fb: ['100063478159416'], x: ['LokamMadhavi'],
        keywords: ['Lokam Madhavi', 'Lokam Naga Madhavi', 'లోకం మాధవి', 'లోకం నాగ మాధవి', 'Nellimarla MLA', 'నెల్లిమర్ల ఎమ్మెల్యే'] },
    { key: 'mla-avanigadda', name: 'Mandali Buddha Prasad', seat: 'avanigadda', fb: ['100063588556259'], x: ['mbuddhaprasad'],
        keywords: ['Mandali Buddha Prasad', 'మండలి బుద్ధ ప్రసాద్', 'మండలి బుద్ధప్రసాద్', 'Avanigadda MLA', 'అవనిగడ్డ ఎమ్మెల్యే'] },
    { key: 'mla-railway-kodur', name: 'Arava Sreedhar', seat: 'kodur', fb: ['61557779925681'], x: [],
        keywords: ['Arava Sreedhar', 'Arava Sridhar', 'అరవ శ్రీధర్', 'Railway Kodur MLA', 'రైల్వే కోడూరు ఎమ్మెల్యే'] },
    { key: 'mla-narasapuram', name: 'Bommidi Narayana Nayakar', seat: 'narasapuram', fb: ['100080220229758'], x: ['BNayakar_JSP'],
        keywords: ['Bommidi Nayakar', 'బొమ్మిడి నాయకర్', 'బొమ్మిడి నారాయణ నాయకర్', 'Narasapuram MLA', 'Narsapuram MLA', 'నరసాపురం ఎమ్మెల్యే', 'నర్సాపురం ఎమ్మెల్యే'] },
];

async function main() {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });

    const Grievance = require('../src/models/Grievance');
    const GrievanceSource = require('../src/models/GrievanceSource');
    const { candidatesInPost, computeLeaderMentionStats } = require('../src/services/leaderMentionService');
    const { withCollectOnly } = require('../src/services/llmProvider');
    const { fetchGrievancesForSource, fetchKeywordGrievances } = require('../src/services/grievanceService');

    const leaders = LEADERS.filter((l) => !ONLY_LEADERS.length || ONLY_LEADERS.includes(l.key));
    const startId = mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 1);

    // Current totals, same association and counting as the dashboard leaderboard.
    const base = await computeLeaderMentionStats(Grievance, { is_active: true });
    const total = new Map(leaders.map((l) => [l.key, base.get(l.seat)?.total || 0]));
    const added = new Map(leaders.map((l) => [l.key, 0]));

    // Work queue per leader: X replies to them, their Facebook Mentions pages, then keywords.
    const queue = new Map();
    for (const l of leaders) {
        const units = [];
        for (const handle of l.fb) {
            const src = await GrievanceSource.findOne({ platform: 'facebook', handle });
            if (src) units.push({ kind: 'page', label: `FB page ${handle}`, sourceId: src.id });
            else console.log(`  (no Mentions source for FB ${handle}: ${l.name}; run seed_grievance_tracking.js)`);
        }
        for (const handle of [...(l.x || [])].reverse()) units.unshift({ kind: 'xreplies', label: `X replies @${handle}`, handle });
        for (const kw of l.keywords) units.push({ kind: 'keyword', label: `keyword "${kw}"`, keyword: kw });
        const want = { x: "xreplies", fb: "page", keywords: "keyword" }[UNITS];
        queue.set(l.key, want ? units.filter((u) => u.kind === want) : units);
    }

    // Public replies under the leader's most-replied recent original tweets,
    // stored as Mentions records tagged to the leader's handle. The reply
    // itself is the relevance (it answers the leader), so the keyword gate is
    // skipped; the leader association still comes from the text (X puts the
    // @handle of the account replied to at the start of every reply).
    const rapidApiXService = require('../src/services/rapidApiXService');
    const { createGrievanceFromPost } = require('../src/services/grievanceService');
    const collectXReplies = async (handle) => {
        const { tweets = [] } = await rapidApiXService.fetchUserTweets(handle, 40);
        const cutoff = Date.now() - X_DAYS * 86400000;
        const own = tweets.filter((t) => !t.is_repost && !t.in_reply_to_id && new Date(t.created_at).getTime() >= cutoff
            && String(t.author_handle || '').toLowerCase() === handle.toLowerCase())
            .sort((a, b) => (Number(b.metrics?.reply) || 0) - (Number(a.metrics?.reply) || 0))
            .filter((t) => Number(t.metrics?.reply) > 0)
            .slice(0, X_TWEETS);
        let stored = 0;
        for (const tw of own) {
            const replies = await rapidApiXService.fetchTweetComments(tw.id);
            for (const r of replies) {
                if (!r?.id || !String(r.text || '').trim()) continue;
                if (String(r.handle || '').toLowerCase() === handle.toLowerCase()) continue; // the leader's own follow-ups
                const created = await createGrievanceFromPost({
                    tweet_id: `x:reply:${r.id}`,
                    text: r.text,
                    url: `https://x.com/${r.handle}/status/${r.id}`,
                    created_at: r.created_at,
                    author: { handle: r.handle, display_name: r.name, profile_image_url: r.avatar || '', is_verified: !!r.verified, follower_count: 0 },
                    media: [],
                    engagement: { likes: r.likes || 0, retweets: 0, replies: 0, views: 0, quotes: 0 },
                    context: {
                        in_reply_to: {
                            tweet_id: String(tw.id),
                            tweet_url: tw.url,
                            posted_by: { handle, display_name: tw.author || handle },
                            content: { text: tw.text || '' },
                            post_date: tw.created_at || null,
                        },
                        conversation_id: tw.conversation_id ? String(tw.conversation_id) : undefined,
                    },
                }, 'x', `@${handle}`, null, { skipKeywordGate: true, vertical: 'cg' });
                if (created) stored += 1;
            }
        }
        console.log(`  X @${handle}: ${own.length} tweets with replies read, ${stored} new replies stored`);
    };

    const table = (title) => {
        console.log(`\n${title} (target ${TARGET} each)`);
        for (const l of leaders) {
            const t = total.get(l.key);
            console.log(`  ${String(t).padStart(5)}  ${t >= TARGET ? 'OK ' : '   '} ${l.name.padEnd(26)} +${added.get(l.key)} this run, ${queue.get(l.key).length} units left`);
        }
    };
    table('Leader totals now');

    if (DRY) {
        console.log(`\n[DRY RUN] would fetch, thinnest first, platform ${PLATFORM}:`);
        for (const l of leaders) {
            if (total.get(l.key) >= TARGET) continue;
            console.log(`  ${l.name}: ${queue.get(l.key).map((u) => u.label).join(' · ')}`);
        }
        await mongoose.disconnect();
        process.exit(0);
    }

    // Credit every post this run created to every focus leader it maps to.
    const counted = new Set();
    const recount = async () => {
        const fresh = await Grievance.find({ _id: { $gte: startId } })
            .select('_id content.text content.full_text content.translated_text posted_by.handle')
            .lean();
        for (const p of fresh) {
            if (counted.has(String(p._id))) continue;
            counted.add(String(p._id));
            const seats = candidatesInPost(p);
            for (const l of leaders) {
                if (!seats.has(l.seat)) continue;
                total.set(l.key, total.get(l.key) + 1);
                added.set(l.key, added.get(l.key) + 1);
            }
        }
    };

    const t0 = Date.now();
    await withCollectOnly(async () => {
        for (;;) {
            const open = leaders.filter((l) => total.get(l.key) < TARGET && queue.get(l.key).length);
            if (!open.length) break;
            open.sort((a, b) => total.get(a.key) - total.get(b.key));
            const l = open[0];
            const unit = queue.get(l.key).shift();
            const before = total.get(l.key);
            try {
                if (unit.kind === 'page') await fetchGrievancesForSource(unit.sourceId);
                else if (unit.kind === 'xreplies') await collectXReplies(unit.handle);
                else await fetchKeywordGrievances(PLATFORM === 'all' ? null : PLATFORM, { only: [unit.keyword] });
            } catch (err) {
                console.warn(`  ${l.name}: ${unit.label} FAILED: ${err.message}`);
            }
            await recount();
            console.log(`[focus] ${l.name.padEnd(26)} ${unit.label.padEnd(40)} ${before} → ${total.get(l.key)}`);
        }
    });

    table(`Done in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    const short = leaders.filter((l) => total.get(l.key) < TARGET);
    if (short.length) {
        console.log(`\nShort of ${TARGET} (sources exhausted for now): ${short.map((l) => `${l.name} ${total.get(l.key)}`).join(', ')}`);
        console.log('More will come from the scheduler; X search is off at the provider until it returns.');
    }
    const pending = await Grievance.countDocuments({ _id: { $gte: startId }, analysis_status: 'pending' });
    console.log(`\nNew posts this run: ${counted.size} (${pending} pending hand review). Keep the backend stopped until the review is applied.`);
    await mongoose.disconnect();
    process.exit(0);
}

main().catch(async (err) => {
    console.error('[focus] failed:', err);
    try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
    process.exit(1);
});
