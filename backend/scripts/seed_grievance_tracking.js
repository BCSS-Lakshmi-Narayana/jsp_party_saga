#!/usr/bin/env node
/**
 * seed_grievance_tracking.js
 * ─────────────────────────────────────────────────────────────────────
 * Seeds Mentions (grievance) tracking for the Andhra Pradesh deployment, "JSP
 * Political Watch" (client: the Jana Sena Party and Deputy CM Pawan Kalyan, a
 * partner in the ruling NDA coalition — complaints about his departments and
 * about the coalition government reach us):
 *
 *   1. Tracked accounts (Grievances → Sources) — posts that TAG or MENTION
 *      these are fetched. 15 per platform (the app's cap). Added the same way
 *      the UI adds them: X handles are looked up through BluGate for the user
 *      id / name / avatar; Facebook pages are resolved to their numeric page id.
 *   2. Tracking keywords (Grievances → Tracking Keywords, also listed on the
 *      Settings page — both read the same `keywords` collection). Same shape the
 *      UI writes: category 'other', weight 75, party-wide, active; language
 *      'te' for Telugu script, 'hi' for Devanagari, 'en' for Latin text,
 *      'all' for @handles/#hashtags;
 *      `kind` handle / hashtag / keyword.
 *
 * Idempotent: existing accounts and keywords are left as they are (an inactive
 * keyword is re-activated). Nothing is deleted.
 *
 *   node scripts/seed_grievance_tracking.js --dry-run   show the plan, write nothing
 *   node scripts/seed_grievance_tracking.js             seed accounts + keywords
 *   node scripts/seed_grievance_tracking.js --keywords-only
 *   node scripts/seed_grievance_tracking.js --sources-only
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const Keyword = require('../src/models/Keyword');
const GrievanceSource = require('../src/models/GrievanceSource');

const DRY = process.argv.includes('--dry-run');
const ONLY_KW = process.argv.includes('--keywords-only');
const ONLY_SRC = process.argv.includes('--sources-only');
const MAX_SOURCES_PER_PLATFORM = 15; // mirrors grievanceController

/* ─── 1. Tracked accounts ───────────────────────────────────────────
 * JSP-only (the client is the Jana Sena Party / Pawan Kalyan; TDP/BJP are
 * coalition partners, not the client). People tag these when they praise,
 * attack or complain to JSP and the Deputy CM's departments (Panchayat Raj,
 * rural roads and water, forests, civil supplies).
 *
 * X — ranked by public replies + quotes on their recent posts, read via
 * api.fxtwitter.com on 2026-12-09; every handle is CONFIRMED in
 * data/state_leader_handles.json:
 *   @PawanKalyan 6.13M (353 replies+quotes per post), @JanaSenaParty 2.65M
 *   (~500/day), @APDeputyCMO 165K (department complaints), @mnadendla 148K
 *   (Civil Supplies). @NagaBabuOffl was removed at the user's request (2026-12-09).
 *   @AndhraPradeshCM was dropped: 8 replies+quotes per post, and what it draws
 *   is about the TDP Chief Minister's government, not JSP.
 *   Next in line: @JSPVeeraMahila (201K, women's wing), @JSPShatagniTeam.
 *
 * Facebook — pages confirmed through authoritative links only (facebook.com
 * itself was not fetched). BluGate resolves each to its numeric page id; a
 * page that does not resolve is skipped, never guessed:
 *   janasenaparty       linked from janasenaparty.org (read 2026-12-09)
 *   JSPVeeraMahila      linked in the bio of @JSPVeeraMahila (2026-12-09)
 *   NadendlaManoharOnline  en.wikipedia external links only (2026-12-09)
 *
 * 10 focus leaders (user decision, 2026-12-10): Pawan Kalyan, Nadendla
 * Manohar, Kandula Durgesh, Sundarapu Vijay Kumar, Bolisetti Srinivas, Pantham
 * Nanaji, Lokam Naga Madhavi, Mandali Buddha Prasad, Arava Sreedhar, Bommidi
 * Narayana Nayakar. Mentions only (public replies, comments, tags), not the
 * profile monitor. Accounts checked 2026-12-10 — X on api.fxtwitter.com,
 * Facebook on the page itself (title, followers, bio naming the seat / role),
 * cross-checked with Wikipedia links and the MLAs' own sites
 * (lokammadhavi.com, sundarapuvijaykumar.com). CONFIRMED accounts only:
 *   Arava Sreedhar's X (@Arava_Sreedhar, 5 followers, created Oct 2026) is
 *   only LIKELY and is left out; his FB page is confirmed.
 *   Ignore look-alikes: @Kandula_Durgesh, @PanthamNanaji (dormant),
 *   @BommidiNayakar, FB /BommidiNayakar (old personal), FB 100069280596975. */
const SOURCES = [
    // X
    { platform: 'x', handle: 'PawanKalyan', display_name: 'Pawan Kalyan (Deputy CM)', designation: 'Deputy Chief Minister; JSP President; MLA, Pithapuram' },
    { platform: 'x', handle: 'JanaSenaParty', display_name: 'JanaSena Party', designation: 'Party' },
    { platform: 'x', handle: 'APDeputyCMO', display_name: 'Deputy CMO, Andhra Pradesh', designation: "Deputy Chief Minister's Office" },
    { platform: 'x', handle: 'mnadendla', display_name: 'Nadendla Manohar', designation: 'Minister, Food & Civil Supplies; JSP PAC Chairman' },
    { platform: 'x', handle: 'kanduladurgesh', display_name: 'Kandula Durgesh', designation: 'Minister, Tourism; MLA, Nidadavole' },
    { platform: 'x', handle: 'vijaysundarapu', display_name: 'Sundarapu Vijay Kumar', designation: 'MLA, Elamanchili' },
    { platform: 'x', handle: 'BolisettiSrinu', display_name: 'Bolisetti Srinivas', designation: 'Govt Whip; MLA, Tadepalligudem' },
    { platform: 'x', handle: 'pantham_nanaji', display_name: 'Pantham Nanaji', designation: 'MLA, Kakinada Rural' },
    { platform: 'x', handle: 'LokamMadhavi', display_name: 'Lokam Naga Madhavi', designation: 'MLA, Nellimarla' },
    { platform: 'x', handle: 'mbuddhaprasad', display_name: 'Mandali Buddha Prasad', designation: 'MLA, Avanigadda' },
    { platform: 'x', handle: 'BNayakar_JSP', display_name: 'Bommidi Narayana Nayakar', designation: 'Govt Whip; MLA, Narasapuram' },
    // Facebook
    { platform: 'facebook', handle: 'janasenaparty', display_name: 'JanaSena Party', designation: 'Party' },
    { platform: 'facebook', handle: 'JSPVeeraMahila', display_name: 'JanaSena Veera Mahila', designation: 'Party' },
    { platform: 'facebook', handle: 'NadendlaManoharOnline', display_name: 'Nadendla Manohar', designation: 'Minister, Food & Civil Supplies; JSP PAC Chairman' },
    // Numeric ids, not slugs: BluGate resolved the slug "PawanKalyan" to an
    // unrelated 0-follower profile (61594265151186) and "kanduladurgesh.official"
    // to a clothing shop (61572597092502). Both ids below checked 2026-12-10
    // against the pages' own recent posts.
    { platform: 'facebook', handle: '100044434506290', display_name: 'Pawan Kalyan', designation: 'Deputy Chief Minister; JSP President; MLA, Pithapuram' },
    { platform: 'facebook', handle: 'APDeputyCMO', display_name: 'Deputy CMO, Andhra Pradesh', designation: "Deputy Chief Minister's Office" },
    { platform: 'facebook', handle: '100044236703479', display_name: 'Kandula Durgesh', designation: 'Minister, Tourism; MLA, Nidadavole' },
    { platform: 'facebook', handle: 'SundarapuVijayJsp', display_name: 'Sundarapu Vijay Kumar', designation: 'MLA, Elamanchili' },
    { platform: 'facebook', handle: 'SrinivasBolisettiOfficial', display_name: 'Bolisetti Srinivas', designation: 'Govt Whip; MLA, Tadepalligudem' },
    { platform: 'facebook', handle: 'PanthamNanaji', display_name: 'Pantham Nanaji', designation: 'MLA, Kakinada Rural' },
    { platform: 'facebook', handle: 'MadhaviLokamm', display_name: 'Lokam Naga Madhavi', designation: 'MLA, Nellimarla' },
    { platform: 'facebook', handle: 'buddhaprasadmandali', display_name: 'Mandali Buddha Prasad', designation: 'MLA, Avanigadda' },
    { platform: 'facebook', handle: '61557779925681', display_name: 'Arava Sreedhar', designation: 'MLA, Railway Kodur' },
    { platform: 'facebook', handle: 'BommidiNayakaroffl', display_name: 'Bommidi Narayana Nayakar', designation: 'Govt Whip; MLA, Narasapuram' },
];

/* ─── 2. Tracking keywords ────────────────────────────────────────── */
const KEYWORDS = [
    // Leaders and government — English / romanised Telugu
    'Pawan Kalyan', 'Deputy CM Pawan Kalyan', 'Janasena', 'Jana Sena Party', 'Nadendla Manohar',
    'Kandula Durgesh', 'Nagababu', 'Chandrababu Naidu', 'Nara Lokesh', 'AP government', 'coalition government AP',
    'kutami prabhutvam', 'Pithapuram MLA',
    // Leaders and government — Telugu
    'పవన్ కళ్యాణ్', 'డిప్యూటీ సీఎం పవన్', 'జనసేన', 'జనసేనాని', 'నాదెండ్ల మనోహర్', 'కందుల దుర్గేష్', 'నాగబాబు',
    'చంద్రబాబు', 'నారా లోకేష్', 'కూటమి ప్రభుత్వం', 'ఏపీ ప్రభుత్వం', 'పిఠాపురం ఎమ్మెల్యే',
    // Ministers' / government handles (posts that tag them)
    '@PawanKalyan', '@APDeputyCMO', '@JanaSenaParty', '@AndhraPradeshCM', '@mnadendla', '@NagaBabuOffl',
    // Attack lines in use — Telugu / romanised Telugu / English
    'సూపర్ సిక్స్ ఫ్లాప్', 'మోసం గ్యారెంటీ', 'ఆడబిడ్డ నిధి', 'నిరుద్యోగ భృతి', 'ప్యాకేజీ స్టార్', 'దత్తపుత్రుడు',
    'రెడ్ బుక్', 'జనసేన ఉద్యోగాల మోసం', 'Super Six flop', 'Babu Surety Mosam Guarantee', 'Jana Sena job scam',
    'Red Book', 'Nara mark election',
    // Issues — English (Pawan Kalyan's departments first)
    'Palle Panduga', 'Adavi Thalli Bata', 'Amarajeevi Jaladhara', 'Jal Jeevan Mission Andhra', 'VB-G RAM G Andhra',
    'panchayat funds Andhra', 'elephant attack Andhra', 'Uppada erosion', 'Pithapuram roads', 'Pithapuram drinking water',
    'Talliki Vandanam', 'Annadata Sukhibhava', 'Stree Shakti', 'Deepam 2', 'NTR Bharosa pension', 'Anna Canteen',
    'Mega DSC', 'Cyclone Arnab', 'crop loss Andhra', 'AP drought mandals',
    // Issues — Telugu
    'పల్లె పండుగ', 'తాగునీటి సమస్య', 'రోడ్లు అధ్వాన్నం', 'ఉపాధి హామీ', 'పింఛన్ రాలేదు', 'తల్లికి వందనం రాలేదు',
    'అన్నదాత సుఖీభవ', 'ఉచిత బస్సు', 'పంట నష్టం', 'ఉప్పాడ',
    // Hashtags
    '#JanaSena', '#PawanKalyan', '#HitlerChandrababu',
];

// The ONLY keywords that get seeded: the lean active set in
// src/data/active_keywords.json (~75 terms). Every active keyword is a paid
// search on every fetch cycle. The lists in this file (and
// src/data/tracking_keywords.json) are the RESERVE — not seeded; move a term
// into active_keywords.json, or add it in the UI, to switch it on.
const ACTIVE_KEYWORDS = Object.values(require('../src/data/active_keywords.json').groups).flat();

const kindOf = (kw) => (kw.startsWith('@') ? 'handle' : kw.startsWith('#') ? 'hashtag' : 'keyword');
const languageOf = (kw) => {
    if (kw.startsWith('@') || kw.startsWith('#')) return 'all';
    if (/[ఀ-౿]/.test(kw)) return 'te';
    return /[ऀ-ॿ]/.test(kw) ? 'hi' : 'en';
};

const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function seedKeywords() {
    const out = { added: 0, reactivated: 0, kept: 0 };
    const seen = new Set();
    for (const raw of ACTIVE_KEYWORDS) {
        const keyword = String(raw).trim();
        const kind = kindOf(keyword);
        const dedupe = `${kind}:${keyword.toLowerCase()}`;
        if (!keyword || seen.has(dedupe)) continue;
        seen.add(dedupe);

        const existing = await Keyword.findOne({
            keyword: { $regex: new RegExp(`^${escapeRx(keyword)}$`, 'i') },
            kind,
            constituency: null,
        });
        if (existing) {
            if (!existing.is_active) {
                out.reactivated += 1;
                if (!DRY) { existing.is_active = true; await existing.save(); }
                console.log(`  REACTIVATE ${kind.padEnd(8)} ${keyword}`);
            } else {
                out.kept += 1;
            }
            continue;
        }
        out.added += 1;
        console.log(`  ADD        ${kind.padEnd(8)} ${languageOf(keyword).padEnd(3)} ${keyword}`);
        if (!DRY) {
            await Keyword.create({
                keyword,
                kind,
                category: 'other',
                language: languageOf(keyword),
                weight: 75,
                is_party_wide: true,
                constituency: null,
                is_active: true,
                owner_user_id: 'system_seed',
            });
        }
    }
    return out;
}

async function seedSources() {
    // Loaded lazily: they reach BluGate, which the keyword-only path never needs.
    const grievanceService = require('../src/services/grievanceService');
    const rapidApiFacebookService = require('../src/services/rapidApiFacebookService');
    const out = { added: 0, kept: 0, skipped_cap: 0, lookup_failed: 0 };

    for (const s of SOURCES) {
        const clean = s.handle.replace(/^@/, '').trim();
        const existing = await GrievanceSource.findOne({
            platform: s.platform,
            $or: [
                { handle: { $regex: new RegExp(`^@?${escapeRx(clean)}$`, 'i') } },
                { display_name: s.display_name },
            ],
        });
        if (existing) { out.kept += 1; console.log(`  KEEP   ${s.platform.padEnd(8)} ${s.handle}`); continue; }

        const count = await GrievanceSource.countDocuments({ platform: s.platform });
        if (count >= MAX_SOURCES_PER_PLATFORM) {
            out.skipped_cap += 1;
            console.log(`  SKIP   ${s.platform.padEnd(8)} ${s.handle} — ${MAX_SOURCES_PER_PLATFORM} ${s.platform} accounts already tracked`);
            continue;
        }

        let profile = null;
        let finalHandle = s.platform === 'x' ? `@${clean}` : clean;
        if (!DRY) {
            try {
                if (s.platform === 'x') {
                    profile = await grievanceService.fetchUserProfile(clean);
                } else {
                    profile = await rapidApiFacebookService.fetchPageDetails(clean);
                    if (profile?.id) finalHandle = String(profile.id);
                }
            } catch (err) {
                console.warn(`    lookup failed for ${s.handle}: ${err.message}`);
            }
            if (!profile) {
                out.lookup_failed += 1;
                console.log(`  SKIP   ${s.platform.padEnd(8)} ${s.handle} — profile lookup failed; not saved (check the handle, or add it from the UI)`);
                continue;
            }
        }

        out.added += 1;
        console.log(`  ADD    ${s.platform.padEnd(8)} ${s.handle}${finalHandle !== s.handle && finalHandle !== `@${clean}` ? ` → ${finalHandle}` : ''}${DRY ? '' : ' (profile found)'}`);
        if (!DRY) {
            await GrievanceSource.create({
                handle: finalHandle,
                display_name: s.display_name || profile?.name || clean,
                profile_image_url: profile?.profileImageUrl || profile?.image,
                x_user_id: s.platform === 'x' ? profile?.id : undefined,
                is_verified: profile?.isVerified || profile?.is_verified || false,
                department: s.designation === 'Party' ? 'Party' : 'Government',
                designation: s.designation,
                platform: s.platform,
                created_by: 'system_seed',
            });
        }
    }
    return out;
}

(async () => {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });
    console.log(`${DRY ? '[DRY RUN] ' : ''}Seeding Mentions tracking into db "${process.env.DB_NAME}"\n`);

    if (!ONLY_KW) {
        console.log('Tracked accounts:');
        const s = await seedSources();
        console.log(`  → added ${s.added}, already there ${s.kept}, skipped (cap) ${s.skipped_cap}${DRY ? '' : `, profile lookups failed ${s.lookup_failed}`}\n`);
    }
    if (!ONLY_SRC) {
        console.log('Tracking keywords:');
        const k = await seedKeywords();
        console.log(`  → added ${k.added}, re-activated ${k.reactivated}, already there ${k.kept}\n`);
    }
    console.log(DRY ? 'Dry run — nothing written.' : 'Done. The Mentions auto-fetch picks these up on its next run (every 10–30 min).');
    await mongoose.disconnect();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
