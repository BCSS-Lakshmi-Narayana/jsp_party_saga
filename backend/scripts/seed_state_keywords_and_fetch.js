/**
 * seed_state_keywords_and_fetch.js
 * ─────────────────────────────────────────────────────────────────────
 * One-shot bootstrap of the Keyword collection for the Andhra Pradesh
 * deployment, "JSP Political Watch" (client: the Jana Sena Party and Deputy CM
 * Pawan Kalyan, a partner in the TDP-led NDA coalition): JSP leaders and
 * MLAs, coalition and opposition leaders, verified handles, campaign hashtags
 * and the issues AP political posts revolve around (Super Six delivery,
 * Pithapuram, Pawan Kalyan's rural-works and forest departments, local-body
 * polls, Amaravati, Polavaram, Vizag steel, the Tirumala laddu case) — for both
 * camps, so YSRCP / Congress attacks on Pawan Kalyan and the government are
 * caught too. English, romanised Telugu, Telugu script and a few Hindi forms.
 * Idempotent — re-running is safe.
 *
 * Monitored ACCOUNTS are seeded separately: `npm run seed:sources`.
 *
 * With --fetch, runs grievanceService.fetchKeywordGrievances for an
 * immediate pull instead of waiting for the scheduler.
 *
 *   node backend/scripts/seed_state_keywords_and_fetch.js
 *   node backend/scripts/seed_state_keywords_and_fetch.js --fetch
 *   node backend/scripts/seed_state_keywords_and_fetch.js --fetch --platform x
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const Keyword = require('../src/models/Keyword');

const RUN_FETCH = process.argv.includes('--fetch');
const platformArgIdx = process.argv.indexOf('--platform');
const PLATFORM = platformArgIdx >= 0 ? process.argv[platformArgIdx + 1] : null;

const KEYWORDS = [
    // Client: Pawan Kalyan, JSP leaders and JSP's 21 MLAs (full names only —
    // bare "Pawan", "Reddy", "Naidu" or "Rao" are shared by millions)
    'Pawan Kalyan', 'Deputy CM Pawan Kalyan', 'Dy CM Pawan Kalyan', 'Power Star Pawan Kalyan', 'Janasena',
    'Jana Sena Party', 'JSP Andhra', 'Janasenani', 'Nadendla Manohar', 'Kandula Durgesh', 'Nagababu',
    'Konidela Nagababu', 'Vallabhaneni Balashowry', 'Tangella Uday Srinivas', 'Pidugu Hari Prasad',
    'Bolisetty Srinivas', 'Pantham Nanaji', 'Arava Sridhar', 'Lokam Naga Madhavi', 'Konathala Ramakrishna',
    'Panchakarla Ramesh Babu', 'Mandali Buddha Prasad', 'Arani Srinivasulu', 'Chirri Balaraju',
    'Bommidi Narayana Nayakar', 'Pulaparthi Ramanjaneyulu', 'Nimmaka Jaya Krishna', 'Deva Varaprasad',
    'Giddi Satyanarayana', 'Bathula Balaramakrishna', 'Patsamatla Dharmaraju', 'Sundarapu Vijay Kumar',
    'Vamsi Krishna Srinivas Yadav',

    // Coalition partners (allies)
    'Chandrababu Naidu', 'CM Chandrababu', 'Nara Lokesh', 'TDP', 'Telugu Desam Party', 'BJP Andhra Pradesh',
    'Andhra Pradesh BJP', 'Daggubati Purandeswari', 'NDA Andhra Pradesh', 'coalition government AP',
    'kutami prabhutvam', 'SVSN Varma',

    // Opposition leaders (so attacks on Pawan Kalyan and the government are caught)
    'YS Jagan', 'Jagan Mohan Reddy', 'YSRCP', 'YSR Congress', 'YCP', 'Botcha Satyanarayana',
    'Sajjala Ramakrishna Reddy', 'Ambati Rambabu', 'Perni Nani', 'Kodali Nani', 'Peddireddy Ramachandra Reddy',
    'Midhun Reddy', 'Vanga Geetha', 'Margani Bharat', 'YS Sharmila', 'APCC', 'Andhra Pradesh Congress',

    // Verified handles (api.fxtwitter.com, 2026-12-08)
    '@PawanKalyan', '@JanaSenaParty', '@APDeputyCMO', '@mnadendla', '@kanduladurgesh', '@NagaBabuOffl',
    '@JSPShatagniTeam', '@ncbn', '@AndhraPradeshCM', '@naralokesh', '@JaiTDP', '@BJP4Andhra', '@ysjagan',
    '@YSRCParty', '@INC_Andhra', '@realyssharmila',

    // Campaign hashtags (party/leader tags; direction tags live in config/hashtagSignals.js)
    '#JanaSena', '#PawanKalyan', '#Janasenani', '#SuperSix', '#SuperSixSuperHit', '#HitlerChandrababu',
    '#JaganannaConnects', '#iTDP', '#YSRCP',

    // Issues — English / romanised Telugu
    'Super Six', 'Super Six schemes', 'Talliki Vandanam', 'Thalliki Vandanam', 'Annadata Sukhibhava',
    'Deepam 2', 'free LPG cylinders Andhra', 'Stree Shakti', 'free bus travel women Andhra', 'Aadabidda Nidhi',
    'unemployment allowance Andhra', 'Nirudyoga Bruthi', 'NTR Bharosa pension', 'Anna Canteen', 'Mega DSC',
    'P4 Zero Poverty', 'Palle Panduga', 'Adavi Thalli Bata', 'Amarajeevi Jaladhara', 'Jal Jeevan Mission Andhra',
    'VB-G RAM G', 'Panchayat Raj Andhra', 'Swachh Andhra', 'kumki elephants', 'elephant attack Andhra',
    'red sanders smuggling', 'Pithapuram', 'Uppada erosion', 'Kakinada', 'Amaravati capital', 'Amaravati land pooling',
    'Polavaram project', 'Banakacherla', 'Vizag steel plant', 'RINL privatisation', 'Tirupati laddu',
    'Google AI hub Visakhapatnam', 'AP local body elections', 'BC reservation AP', 'Red Book', 'AP liquor scam',
    'Cyclone Arnab', 'AP drought mandals', 'special category status', 'delimitation Andhra Pradesh',
    'Andhra Pradesh assembly', 'Andhra Pradesh cabinet', 'Andhra Pradesh High Court', 'AP government',

    // Issues — Telugu script
    'పవన్ కళ్యాణ్', 'పవన్ కల్యాణ్', 'డిప్యూటీ సీఎం పవన్', 'జనసేన', 'జనసేనాని', 'జనసైనికులు', 'నాదెండ్ల మనోహర్',
    'కందుల దుర్గేష్', 'నాగబాబు', 'చంద్రబాబు', 'నారా లోకేష్', 'టీడీపీ', 'తెలుగుదేశం', 'బీజేపీ', 'కూటమి ప్రభుత్వం',
    'ఏపీ ప్రభుత్వం', 'జగన్', 'వైసీపీ', 'వైఎస్సార్సీపీ', 'షర్మిల', 'కాంగ్రెస్', 'సూపర్ సిక్స్', 'తల్లికి వందనం',
    'అన్నదాత సుఖీభవ', 'దీపం 2', 'స్త్రీ శక్తి', 'ఉచిత బస్సు', 'ఆడబిడ్డ నిధి', 'నిరుద్యోగ భృతి', 'పింఛన్',
    'అన్న క్యాంటీన్', 'మెగా డీఎస్సీ', 'పల్లె పండుగ', 'ఉపాధి హామీ', 'తాగునీరు', 'పిఠాపురం', 'ఉప్పాడ', 'అమరావతి',
    'పోలవరం', 'విశాఖ ఉక్కు', 'తిరుమల లడ్డూ', 'రెడ్ బుక్', 'స్థానిక సంస్థల ఎన్నికలు', 'సర్పంచ్ ఎన్నికలు',
    'బీసీ రిజర్వేషన్', 'పంట నష్టం', 'తుఫాన్', 'అవినీతి', 'శాసనసభ', 'అసెంబ్లీ',

    // Hindi forms used in national/Hindi press (Pawan Kalyan's Sanatana speeches get Hindi coverage)
    'पवन कल्याण', 'चंद्रबाबू नायडू', 'जगन मोहन रेड्डी', 'आंध्र प्रदेश सरकार', 'जनसेना',
];

// The ONLY keywords that get seeded: the lean active set in
// src/data/active_keywords.json (~75 terms). Every active keyword is a paid
// search on every fetch cycle. The lists in this file (and
// src/data/tracking_keywords.json) are the RESERVE — not seeded; move a term
// into active_keywords.json, or add it in the UI, to switch it on.
const ACTIVE_KEYWORDS = Object.values(require('../src/data/active_keywords.json').groups).flat();

const languageOf = (kw) => {
    if (kw.startsWith('@') || kw.startsWith('#')) return 'all';
    if (/[\u0C00-\u0C7F]/.test(kw)) return 'te';
    return /[\u0900-\u097F]/.test(kw) ? 'hi' : 'en';
};

async function upsertKeywords() {
    let added = 0, reactivated = 0, kept = 0;
    for (const raw of ACTIVE_KEYWORDS) {
        const kw = String(raw).trim();
        if (!kw) continue;
        let kind = 'keyword';
        if (kw.startsWith('@')) kind = 'handle';
        else if (kw.startsWith('#')) kind = 'hashtag';

        const existing = await Keyword.findOne({
            keyword: { $regex: new RegExp(`^${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
            kind,
            constituency: null,
        });
        if (existing) {
            if (!existing.is_active) {
                existing.is_active = true;
                await existing.save();
                reactivated += 1;
            } else {
                kept += 1;
            }
            continue;
        }
        await Keyword.create({
            keyword: kw,
            kind,
            category: 'other',
            language: languageOf(kw),
            is_party_wide: true,
            constituency: null,
            is_active: true,
            owner_user_id: 'system_seed',
            weight: 75,
        });
        added += 1;
    }
    return { added, reactivated, kept };
}

async function main() {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing');
    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(process.env.MONGODB_URI, dbName ? { dbName } : undefined);
    console.log(`[seed-ap] connected (db=${dbName || 'default'})`);

    const summary = await upsertKeywords();
    console.log('[seed-ap] keywords:', summary);

    if (RUN_FETCH) {
        const grievanceService = require('../src/services/grievanceService');
        console.log(`[seed-ap] running fetchKeywordGrievances(${PLATFORM ? `'${PLATFORM}'` : 'null /* ALL platforms */'})`);
        const t0 = Date.now();
        try {
            const result = await grievanceService.fetchKeywordGrievances(PLATFORM);
            console.log('[seed-ap] fetch result:', result, 'ms:', Date.now() - t0);
        } catch (err) {
            console.error('[seed-ap] fetch failed:', err.message);
        }
    } else {
        console.log('[seed-ap] (skip fetch — re-run with --fetch to pull content immediately)');
    }

    await mongoose.disconnect();
    console.log('[seed-ap] done');
}

main().catch((err) => { console.error('[seed-ap] failed:', err); process.exit(1); });
