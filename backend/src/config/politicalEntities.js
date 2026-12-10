/**
 * politicalEntities.js
 * ─────────────────────────────────────────────────────────────────────
 * Andhra Pradesh political entity graph — a DERIVED VIEW over `politicalData.js`,
 * which remains the single source of truth for who exists in the political universe.
 *
 * What this layer adds:
 *   • alignment        — 'ally' | 'opposition' | 'neutral'
 *   • scope            — 'state' | 'national'
 *   • priority         — ranking hint only; NEVER a stance decision
 *   • aliases          — transliterations, nicknames, handles, symbol names,
 *                        and hand-curated NATIVE-SCRIPT spellings
 *   • ALIAS_INDEX      — alias → primary entity (longest alias first)
 *   • ALIAS_CANDIDATES — alias → ALL entities claiming it (ambiguity-aware)
 *
 * IMPORTANT:
 *   This module resolves ENTITY IDENTITY. It does NOT decide political stance.
 *   Stance is decided downstream by services/stanceEngine.js from
 *   (target, target_tone, author) — never from priority or mention order.
 *
 * ⚠ ALIGNMENT IS STATE-SPECIFIC: the client is the Jana Sena Party (JSP), a
 *   partner in the NDA coalition government of Andhra Pradesh. The TDP (which
 *   leads the government) and the BJP are its coalition partners and sit on the
 *   'ally' side — and so does the BJP-led Union government. The YSRCP is the
 *   main opposition, with the Congress and the Left. The stance engine is
 *   binary, so "ally" means "our side of the matrix"; the client focus
 *   (Pawan Kalyan, Jana Sena) is carried by PRIMARY/SECONDARY_TARGET_KEY.
 *
 * ⚠ TELUGU IS SHARED WITH TELANGANA. Telugu-script aliases here name AP people
 *   and AP institutions specifically ("ఏపీ హైకోర్టు", not bare "హైకోర్టు"), so a
 *   Telangana story does not resolve to an AP entity.
 */

const {
    OUR_PARTY,
    ALLY_PARTIES,
    OPPOSITION_PARTIES,
    CABINET_MINISTERS,
    PRESIDING_OFFICERS,
    PARTY_ORG_LEADERS,
    NATIONAL_ALLY_LEADERS,
    NATIONAL_OPPOSITION_LEADERS,
    ALLY_MLAS,
    ALLY_MPS,
    OPPOSITION_LEADERS,
} = require('./politicalData');
const { STATE_NAME } = require('./deployment');

/* ─── priority ──────────────────────────────────────────────────────── */

/**
 * Priority is ONLY an entity-ranking hint, used to pick a `primary_target`
 * for display when several entities are mentioned.
 *
 * It must NEVER be used as:
 *   priority → target        (that is `sentiment_target`, extracted per-post)
 *   priority → stance        (that is stanceEngine)
 *   priority → client relevance
 */
const PRIORITY = {
    CHIEF_MINISTER: 100,
    DEPUTY_CM: 95,
    PARTY_CHIEF: 94,
    RULING_PARTY: 90,
    OPPOSITION_CHIEF: 88,
    OPPOSITION_PARTY: 86,
    CABINET_MINISTER: 80,
    ALLY_PARTY: 75,
    PRESIDING_OFFICER: 70,
    MP: 60,
    OPPOSITION_SENIOR: 58,
    MLA: 55,
    NATIONAL_LEADER: 50,
    NEUTRAL_INSTITUTION: 30,
};

/* ─── curated aliases ───────────────────────────────────────────────── */

/**
 * Hand-curated aliases keyed by the `id` used in politicalData.js.
 *
 * WHY THIS MATTERS MORE THAN ANYTHING ELSE IN THIS FILE:
 * The Stage 2 deterministic pre-scan reads the ORIGINAL post text.
 * Andhra posts often name a leader only in Telugu script (Eenadu, Sakshi,
 * Andhra Jyothy, TV9 Telugu) or by a nickname ("PK", "Power Star", "Senani",
 * "CBN", "Jagan Anna"). Without that alias here, Stage 2 cannot see the leader,
 * and Stage 4 has no camp to attach a stance to — the post silently drops to
 * `general_politics`.
 *
 * Telugu spellings follow Telugu press usage. Also included:
 *   • MACHINE-TRANSLATION spellings — the pipeline pre-translates to English
 *     before the LLM extracts actors, and translators vary the spelling.
 *   • Legacy pipeline keys ('bsk', 'bsk_son') so stored `target_entity` values
 *     keep resolving to the primary/secondary client leaders.
 *
 * Very common given names/surnames ("pawan", "kalyan", "reddy", "naidu",
 * "lokesh", "chowdary", "raju") and two-letter initials ("PK", "YS") are
 * deliberately NOT aliases on their own: they would match unrelated people
 * and text (and anything under 3 characters is dropped anyway).
 */
const CURATED_ALIASES = {
    // ── the client: Jana Sena ──
    "pawan-kalyan": ["pawan kalyan", "pawankalyan", "pawan kalyan garu", "konidela pawan kalyan", "deputy cm pawan kalyan", "dy cm pawan kalyan", "dcm pawan kalyan", "deputy chief minister pawan kalyan", "ap deputy cm", "andhra pradesh deputy cm", "deputy cm of andhra pradesh", "power star", "powerstar", "janasenani", "jana senani", "senani", "@pawankalyan", "@apdeputycmo", "#pawankalyan", "#dcmpawankalyan", "bsk", "పవన్ కళ్యాణ్", "పవన్ కల్యాణ్", "పవన్‌కళ్యాణ్", "పవన్‌ కళ్యాణ్", "కొణిదెల పవన్ కళ్యాణ్", "డిప్యూటీ సీఎం పవన్ కళ్యాణ్", "డిప్యూటీ సీఎం పవన్", "ఉప ముఖ్యమంత్రి పవన్ కళ్యాణ్", "ఉపముఖ్యమంత్రి పవన్ కళ్యాణ్", "ఏపీ డిప్యూటీ సీఎం", "పవర్ స్టార్", "పవర్‌స్టార్", "జనసేనాని", "సేనాని", "पवन कल्याण", "pithapuram mla", "పిఠాపురం ఎమ్మెల్యే"],
    "nadendla-manohar": ["nadendla manohar", "minister nadendla", "minister nadendla manohar", "@mnadendla", "bsk_son", "నాదెండ్ల మనోహర్", "మంత్రి నాదెండ్ల మనోహర్", "మంత్రి నాదెండ్ల", "tenali mla", "తెనాలి ఎమ్మెల్యే"],
    "kandula-durgesh": ["kandula durgesh", "minister kandula durgesh", "minister durgesh", "durgesh kandula", "@kanduladurgesh", "కందుల దుర్గేష్", "మంత్రి కందుల దుర్గేష్", "మంత్రి దుర్గేష్", "nidadavole mla", "నిడదవోలు ఎమ్మెల్యే"],
    // ── the 10 focus leaders' MLAs (10 Dec 2026): spellings in use + "<seat> MLA" ──
    "mla-yelamanchili": ["sundarapu vijay kumar", "sundarapu vijaykumar", "@vijaysundarapu", "సుందరపు విజయ్ కుమార్", "సుందరపు విజయ్‌కుమార్", "సుందరపు విజయకుమార్", "elamanchili mla", "yelamanchili mla", "yalamanchili mla", "ఎలమంచిలి ఎమ్మెల్యే", "యలమంచిలి ఎమ్మెల్యే"],
    "mla-tadepalligudem": ["bolisetti srinivas", "bolisetty srinivas", "bolisetti srinu", "@bolisettisrinu", "బోలిశెట్టి శ్రీనివాస్", "బొలిశెట్టి శ్రీనివాస్", "బొలిశెట్టి శ్రీను", "tadepalligudem mla", "తాడేపల్లిగూడెం ఎమ్మెల్యే"],
    "mla-kakinada-rural": ["pantham nanaji", "pantham venkateswara rao", "pantam nanaji", "pantam venkateswara rao", "@pantham_nanaji", "పంతం నానాజీ", "పంతం వెంకటేశ్వరరావు", "kakinada rural mla", "కాకినాడ రూరల్ ఎమ్మెల్యే"],
    "mla-nellimarla": ["lokam naga madhavi", "lokam madhavi", "madhavi lokam", "@lokammadhavi", "లోకం నాగ మాధవి", "లోకం మాధవి", "nellimarla mla", "నెల్లిమర్ల ఎమ్మెల్యే"],
    "mla-avanigadda": ["mandali buddha prasad", "mandali buddhaprasad", "@mbuddhaprasad", "మండలి బుద్ధ ప్రసాద్", "మండలి బుద్ధప్రసాద్", "avanigadda mla", "అవనిగడ్డ ఎమ్మెల్యే"],
    "mla-railway-kodur": ["arava sreedhar", "arava sridhar", "అరవ శ్రీధర్", "railway kodur mla", "railway koduru mla", "రైల్వే కోడూరు ఎమ్మెల్యే"],
    "mla-narasapuram": ["bommidi narayana nayakar", "bommidi nayakar", "bommidi nayakkar", "@bnayakar_jsp", "బొమ్మిడి నారాయణ నాయకర్", "బొమ్మిడి నాయకర్", "narasapuram mla", "narsapuram mla", "నరసాపురం ఎమ్మెల్యే", "నర్సాపురం ఎమ్మెల్యే"],
    "konidela-nagababu": ["nagababu", "naga babu", "konidela nagababu", "k nagababu", "నాగబాబు", "కొణిదెల నాగబాబు"],
    // ── coalition partners ──
    "n-chandrababu-naidu": ["chandrababu naidu", "chandra babu naidu", "nara chandrababu naidu", "n chandrababu naidu", "chandrababu", "cbn", "cm chandrababu", "cm chandrababu naidu", "cm naidu", "ap cm", "andhra pradesh cm", "chief minister naidu", "chief minister chandrababu naidu", "@ncbn", "@ap_cmo", "#cbn", "చంద్రబాబు నాయుడు", "నారా చంద్రబాబు నాయుడు", "చంద్రబాబు", "సీఎం చంద్రబాబు", "సీఎం చంద్రబాబు నాయుడు", "ముఖ్యమంత్రి చంద్రబాబు", "ముఖ్యమంత్రి చంద్రబాబు నాయుడు", "ఏపీ సీఎం", "चंद्रबाबू नायडू", "चंद्रबाबू"],
    "nara-lokesh": ["nara lokesh", "minister lokesh", "minister nara lokesh", "@naralokesh", "#naralokesh", "నారా లోకేష్", "నారా లోకేశ్", "మంత్రి లోకేష్", "మంత్రి నారా లోకేష్", "नारा लोकेश"],
    "pvn-madhav": ["pvn madhav", "p v n madhav", "madhav bjp", "ap bjp president madhav", "పీవీఎన్ మాధవ్"],
    "daggubati-purandeswari": ["purandeswari", "daggubati purandeswari", "d purandeswari", "పురందేశ్వరి", "దగ్గుబాటి పురందేశ్వరి"],
    // ── opposition ──
    "ys-jagan-mohan-reddy": ["ys jagan", "y s jagan", "ys jagan mohan reddy", "y s jagan mohan reddy", "jagan mohan reddy", "jaganmohan reddy", "jagan reddy", "jagan anna", "jagananna", "former cm jagan", "ex cm jagan", "ysjagan", "@ysjagan", "#ysjagan", "jagan", "జగన్", "వైఎస్ జగన్", "వైఎస్‌ జగన్", "జగన్ మోహన్ రెడ్డి", "జగన్మోహన్ రెడ్డి", "వైఎస్ జగన్మోహన్ రెడ్డి", "జగనన్న", "మాజీ సీఎం జగన్", "మాజీ ముఖ్యమంత్రి జగన్", "जगन मोहन रेड्डी", "जगन"],
    "ys-sharmila": ["ys sharmila", "y s sharmila", "sharmila reddy", "apcc president sharmila", "@realyssharmila", "షర్మిల", "వైఎస్ షర్మిల", "వైఎస్‌ షర్మిల"],
    "botcha-satyanarayana": ["botcha satyanarayana", "botsa satyanarayana", "botcha", "బొత్స సత్యనారాయణ", "బొత్స"],
    "vijayasai-reddy": ["vijayasai reddy", "vijaya sai reddy", "v vijayasai reddy", "విజయసాయి రెడ్డి"],
    "sajjala-ramakrishna-reddy": ["sajjala", "sajjala ramakrishna reddy", "సజ్జల", "సజ్జల రామకృష్ణారెడ్డి"],
    "perni-nani": ["perni nani", "perni venkataramaiah", "పేర్ని నాని"],
    "kodali-nani": ["kodali nani", "kodali venkateswara rao", "కొడాలి నాని"],
    "ambati-rambabu": ["ambati rambabu", "అంబటి రాంబాబు"],
    "rk-roja": ["rk roja", "r k roja", "roja selvamani", "former minister roja", "ఆర్కే రోజా", "మాజీ మంత్రి రోజా"],
    // ── national ──
    "narendra-modi": ["నరేంద్ర మోదీ", "నరేంద్ర మోడీ", "మోదీ", "మోడీ", "ప్రధాని మోదీ", "ప్రధాని మోడీ", "नरेंद्र मोदी", "मोदी"],
    "amit-shah": ["అమిత్ షా", "अमित शाह"],
    "nirmala-sitharaman": ["నిర్మలా సీతారామన్"],
    "rahul-gandhi": ["rahul gandhi", "రాహుల్ గాంధీ", "राहुल गांधी"],
    "mallikarjun-kharge": ["mallikarjun kharge", "aicc president kharge", "@kharge", "మల్లికార్జున ఖర్గే", "मल्लिकार्जुन खड़गे"],
    "priyanka-gandhi": ["priyanka gandhi", "ప్రియాంక గాంధీ"],
};

/**
 * Party-level aliases, keyed by the party id in politicalData.js.
 * Symbol names ("glass tumbler", "cycle", "fan") are how ordinary posts often
 * refer to a party without naming it.
 */
const PARTY_ALIASES = {
    jsp: ["jsp", "janasena", "jana sena", "jana sena party", "janasena party", "janasainik", "janasainiks", "jana sainiks", "glass tumbler", "glass symbol", "glass party", "@janasenaparty", "#janasena", "#janasenaparty", "జనసేన", "జనసేన పార్టీ", "జన సేన", "జనసైనికులు", "జనసైనికుడు", "గాజు గ్లాసు", "जनसेना"],
    tdp: ["tdp", "telugu desam", "telugu desam party", "telugudesam", "cycle party", "cycle symbol", "@jaitdp", "#tdp", "టీడీపీ", "తెలుగుదేశం", "తెలుగు దేశం", "తెలుగుదేశం పార్టీ", "తెదేపా", "टीडीपी", "तेलुगु देशम"],
    bjp: ["bjp", "bjp andhra pradesh", "ap bjp", "andhra pradesh bjp", "bharatiya janata party", "bharatiya janta party", "lotus party", "@bjp4andhra", "@bjp4india", "#bjp", "బీజేపీ", "బిజెపి", "భాజపా", "భారతీయ జనతా పార్టీ", "ఏపీ బీజేపీ", "भाजपा", "बीजेपी"],
    ysrcp: ["ysrcp", "ysrc", "ycp", "ysr congress", "ysr congress party", "yuvajana sramika rythu congress", "yuvajana sramika rythu congress party", "fan party", "fan symbol", "@ysrcparty", "#ysrcp", "#ycp", "వైఎస్సార్సీపీ", "వైఎస్ఆర్‌సీపీ", "వైఎస్ఆర్సీపీ", "వైసీపీ", "వైకాపా", "వైఎస్సార్ కాంగ్రెస్", "వైఎస్ఆర్ కాంగ్రెస్", "ఫ్యాన్ పార్టీ"],
    inc: ["congress", "indian national congress", "ap congress", "andhra pradesh congress", "apcc", "andhra pradesh congress committee", "hand symbol party", "@inc_andhra", "@incindia", "#congress", "కాంగ్రెస్", "కాంగ్రెస్ పార్టీ", "ఏపీసీసీ", "कांग्रेस"],
    cpi: ["cpi", "communist party of india", "సీపీఐ"],
    cpm: ["cpi(m)", "cpim", "cpm", "communist party of india (marxist)", "సీపీఎం", "సీపీఐ(ఎం)"],
    bsp: ["bsp", "bahujan samaj party", "elephant party", "బీఎస్పీ"],
};

/**
 * Institutions that must resolve to a NAME but must never be scored as a
 * political camp. Complaints about the police are civic grievances, not
 * attacks on the opposition.
 */
const NEUTRAL_ENTITIES = {
    ap_police: {
        canonical: 'Andhra Pradesh Police',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['ap police', 'andhra pradesh police', 'andhra police', 'ap dgp', 'dgp andhra pradesh', 'vijayawada police', 'visakhapatnam police', 'vizag police', 'guntur police', 'tirupati police', '@appolice100', 'ఏపీ పోలీసులు', 'ఏపీ పోలీస్', 'ఆంధ్రప్రదేశ్ పోలీస్', 'ఏపీ డీజీపీ'],
    },
    election_commission: {
        canonical: 'Election Commission',
        type: 'institution',
        alignment: 'neutral',
        scope: 'national',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: [
            'election commission', 'eci', 'ceo andhra pradesh', 'chief electoral officer andhra pradesh',
            'state election commission', 'ఎన్నికల సంఘం', 'ఎన్నికల కమిషన్', 'రాష్ట్ర ఎన్నికల సంఘం',
        ],
    },
    ap_high_court: {
        canonical: 'High Court of Andhra Pradesh',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: [
            'ap high court', 'andhra pradesh high court', 'high court of andhra pradesh', 'ap hc',
            'ఏపీ హైకోర్టు', 'ఆంధ్రప్రదేశ్ హైకోర్టు',
        ],
    },
    ap_governor: {
        canonical: 'Governor of Andhra Pradesh',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        // Justice S. Abdul Nazeer, in office since 24 Feb 2023.
        aliases: ['governor of andhra pradesh', 'ap governor', 'andhra pradesh governor', 'raj bhavan vijayawada', 'lok bhavan vijayawada', 'abdul nazeer', 'justice abdul nazeer', 's abdul nazeer', 'ఏపీ గవర్నర్', 'గవర్నర్ అబ్దుల్ నజీర్', 'అబ్దుల్ నజీర్'],
    },
    ap_acb: {
        canonical: 'Andhra Pradesh Anti-Corruption Bureau',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['ap acb', 'acb andhra pradesh', 'ap lokayukta', 'andhra pradesh lokayukta', 'ap cid', 'cid andhra pradesh', 'ఏపీ ఏసీబీ', 'ఏపీ సీఐడీ'],
    },
    // State recruitment bodies: complaints about exams are civic grievances,
    // not attacks by or on a political camp.
    ap_psc: {
        canonical: 'Andhra Pradesh Public Service Commission',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['appsc', 'andhra pradesh public service commission', 'ఏపీపీఎస్సీ'],
    },
    // Pawan Kalyan's elder brother; film star, not in politics since 2014.
    // Named so his posts and coverage resolve, but never a political camp.
    chiranjeevi: {
        canonical: 'Chiranjeevi',
        type: 'person',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['chiranjeevi', 'megastar chiranjeevi', 'konidela chiranjeevi', '@kchiruTweets', 'చిరంజీవి', 'మెగాస్టార్ చిరంజీవి', 'మెగాస్టార్'],
    },
    ap_ttd: {
        canonical: 'Tirumala Tirupati Devasthanams',
        type: 'institution',
        alignment: 'neutral',
        scope: 'state',
        priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['ttd', 'tirumala tirupati devasthanams', 'tirumala tirupati devasthanam', 'ttd board', 'టీటీడీ', 'తిరుమల తిరుపతి దేవస్థానం'],
    },
    // Farmer, labour, student and employee groups that campaign against the
    // government. Named so their posts and coverage are recognised as Andhra
    // content; NOT a political camp — stance comes from what is said about the
    // government (praising farmers is not an attack on the client).
    ap_amaravati_jac: {
        canonical: 'Amaravati Farmers JAC', type: 'organisation', alignment: 'neutral', scope: 'state', priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['amaravati jac', 'amaravati farmers jac', 'amaravati parirakshana samithi', 'amaravati farmers', 'అమరావతి జేఏసీ', 'అమరావతి రైతులు'],
    },
    ap_rythu_sangham: {
        canonical: 'AP Rythu Sangham', type: 'organisation', alignment: 'neutral', scope: 'state', priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['ap rythu sangham', 'andhra pradesh rythu sangham', 'rythu sangham', 'ఏపీ రైతు సంఘం', 'రైతు సంఘం'],
    },
    vizag_steel_committee: {
        canonical: 'Visakha Ukku Parirakshana Porata Committee', type: 'organisation', alignment: 'neutral', scope: 'state', priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['visakha ukku parirakshana porata committee', 'vizag steel porata committee', 'save vizag steel', 'vizag steel plant workers', 'visakha ukku', 'విశాఖ ఉక్కు పరిరక్షణ పోరాట కమిటీ', 'విశాఖ ఉక్కు'],
    },
    ap_employees_jac: {
        canonical: 'AP Employees JAC', type: 'organisation', alignment: 'neutral', scope: 'state', priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['ap employees jac', 'apngos', 'ap ngos', 'ap jac amaravati', 'ap teachers federation', 'aptf', 'ఏపీ ఎన్జీవోలు', 'ఉద్యోగ సంఘాలు'],
    },
    ap_asha_union: {
        canonical: 'ASHA and Anganwadi Workers Unions (AP)', type: 'organisation', alignment: 'neutral', scope: 'state', priority: PRIORITY.NEUTRAL_INSTITUTION,
        aliases: ['asha workers union', 'asha workers association', 'anganwadi workers union', 'anganwadi union', 'ఆశా వర్కర్ల సంఘం', 'అంగన్వాడీ వర్కర్ల సంఘం', 'అంగన్‌వాడీ కార్యకర్తలు'],
    },
};

/**
 * The STATE GOVERNMENT as an entity — the NDA coalition government the client
 * belongs to. Departments, the public-relations department and the government's
 * own name all mean "the government" in a post; without this they matched
 * nothing, so a post crediting or blaming "the government" of a department had
 * no target. Party 'tdp' because the TDP leads the coalition; alignment is
 * 'ally' because Jana Sena is in government and shares its record.
 */
const STATE_GOVERNMENT_ENTITY = {
    canonical: `Government of ${STATE_NAME}`,
    type: 'government',
    party: 'tdp',
    alignment: 'ally',
    scope: 'state',
    priority: PRIORITY.RULING_PARTY,
    aliases: [
        'government of andhra pradesh', 'andhra pradesh government', 'govt of andhra pradesh', 'andhra pradesh govt',
        'ap government', 'ap govt', 'ap state government', 'ap sarkar', 'kootami government', 'coalition government', 'coalition govt', 'alliance government',
        'kootami prabhutvam', 'nda government in andhra pradesh', 'nda govt in ap',
        'ap i&pr', 'i&pr andhra pradesh',
        'ఏపీ ప్రభుత్వం', 'ఆంధ్రప్రదేశ్ ప్రభుత్వం', 'రాష్ట్ర ప్రభుత్వం', 'కూటమి ప్రభుత్వం', 'కూటమి సర్కార్', 'ఎన్డీఏ ప్రభుత్వం',
    ],
};

/**
 * The UNION (Central) government — BJP-led NDA, which Jana Sena and the TDP
 * belong to, so ALLY in this deployment (the opposite of the Karnataka build).
 * Posts thanking "the Centre" for Polavaram or Amaravati funds are credit to
 * the client's side; YSRCP attacks on "the Centre" are attacks on it.
 * Aliases are deliberately specific — bare "centre" also means a place.
 */
const UNION_GOVERNMENT_ENTITY = {
    canonical: 'Union Government (Centre)',
    type: 'government',
    party: 'bjp',
    alignment: 'ally',
    scope: 'national',
    priority: PRIORITY.ALLY_PARTY,
    aliases: [
        'union government', 'union govt', 'central government', 'central govt', 'centre government', 'centre govt',
        'the centre', "centre's", 'modi government', 'modi govt', 'modi sarkar', 'government of india',
        'కేంద్ర ప్రభుత్వం', 'మోదీ ప్రభుత్వం', 'मोदी सरकार', 'केंद्र सरकार',
    ],
};

/* ─── helpers ───────────────────────────────────────────────────────── */

const clean = (v) => String(v || '').trim();

/** Aliases contributed automatically by a politicalData.js roster entry. */
const deriveRosterAliases = (leader) => {
    const out = [
        clean(leader.name),
        clean(leader.shortName),
        ...(leader.aliases || []).map(clean),
    ];

    for (const handle of leader.handles || []) {
        const bare = clean(handle).replace(/^@/, '');
        if (!bare) continue;
        out.push(`@${bare}`);
        out.push(bare.toLowerCase());
    }

    return out.filter(Boolean);
};

const buildLeaderEntity = (leader, { alignment, priority, scope = leader.scope || 'state' }) => ({
    canonical: leader.name,
    type: 'person',
    party: (leader.party || '').toLowerCase() || null,
    role: leader.role || null,
    constituency: leader.constituency || null,
    district: leader.district || null,
    scope,
    alignment,
    priority,
    derived: !!leader.derived,
    aliases: [
        ...new Set([
            ...deriveRosterAliases(leader),
            ...(leader.native_aliases || []),
            ...(CURATED_ALIASES[leader.id] || []),
        ]),
    ],
});

const ministerPriority = (leader) => {
    const role = (leader.role || '').toLowerCase();
    if (role.includes('chief minister') && !role.includes('deputy')) return PRIORITY.CHIEF_MINISTER;
    if (role.includes('deputy chief minister')) return PRIORITY.DEPUTY_CM;
    return PRIORITY.CABINET_MINISTER;
};

const oppositionPriority = (leader) => {
    const role = (leader.role || '').toLowerCase();
    if (role.includes('leader of opposition') || (role.includes('president') && !role.includes('working'))) {
        return PRIORITY.OPPOSITION_CHIEF;
    }
    if (role === 'mp' || role.startsWith('mp,')) return PRIORITY.MP;
    if (role === 'mla') return PRIORITY.MLA;
    return PRIORITY.OPPOSITION_SENIOR;
};

/* ─── build the entity graph ────────────────────────────────────────── */

const POLITICAL_ENTITIES = {};

const addLeaders = (leaders, opts) => {
    for (const leader of leaders) {
        if (POLITICAL_ENTITIES[leader.id]) continue;
        POLITICAL_ENTITIES[leader.id] = buildLeaderEntity(leader, {
            alignment: opts.alignment,
            priority: typeof opts.priority === 'function' ? opts.priority(leader) : opts.priority,
            ...(opts.scope ? { scope: opts.scope } : {}),
        });
    }
};

addLeaders(CABINET_MINISTERS, { alignment: 'ally', priority: ministerPriority });
addLeaders(PARTY_ORG_LEADERS, {
    alignment: 'ally',
    priority: (l) => (/president|chairman|political affairs committee/i.test(l.role || '') ? PRIORITY.PARTY_CHIEF : PRIORITY.OPPOSITION_SENIOR),
});
addLeaders(PRESIDING_OFFICERS, { alignment: 'ally', priority: PRIORITY.PRESIDING_OFFICER });
addLeaders(NATIONAL_ALLY_LEADERS, { alignment: 'ally', priority: PRIORITY.NATIONAL_LEADER, scope: 'national' });
addLeaders([...ALLY_MLAS, ...ALLY_MPS], {
    alignment: 'ally',
    priority: (l) => (/^mp/i.test(l.role || '') ? PRIORITY.MP : PRIORITY.MLA),
});
addLeaders(OPPOSITION_LEADERS.filter((l) => l.scope !== 'national'), { alignment: 'opposition', priority: oppositionPriority });
addLeaders(NATIONAL_OPPOSITION_LEADERS, { alignment: 'opposition', priority: PRIORITY.NATIONAL_LEADER, scope: 'national' });

/* ── parties ── */

const buildPartyEntity = (party, alignment, priority) => ({
    canonical: party.full_name || party.name,
    type: 'party',
    party: party.id,
    role: null,
    constituency: null,
    district: null,
    scope: 'state',
    alignment,
    priority,
    derived: false,
    aliases: [
        ...new Set([
            clean(party.name),
            clean(party.full_name),
            ...(party.aliases || []).map(clean),
            ...(PARTY_ALIASES[party.id] || []),
            // The party's own accounts (politicalData merges the verified registry).
            ...(party.handles || []).flatMap((h) => {
                const bare = clean(h).replace(/^@/, '');
                return bare ? [`@${bare}`, bare] : [];
            }),
        ].filter(Boolean)),
    ],
});

POLITICAL_ENTITIES[OUR_PARTY.id] = buildPartyEntity(OUR_PARTY, 'ally', PRIORITY.RULING_PARTY);

for (const party of ALLY_PARTIES) {
    POLITICAL_ENTITIES[party.id] = buildPartyEntity(party, 'ally', PRIORITY.ALLY_PARTY);
}

for (const party of OPPOSITION_PARTIES) {
    POLITICAL_ENTITIES[party.id] = buildPartyEntity(
        party,
        'opposition',
        (party.id === 'ysrcp' || party.id === 'inc') ? PRIORITY.OPPOSITION_PARTY : PRIORITY.OPPOSITION_SENIOR,
    );
}

/* ── neutral institutions ── */

for (const [key, ent] of Object.entries(NEUTRAL_ENTITIES)) {
    POLITICAL_ENTITIES[key] = { ...ent, derived: false };
}

/* ── the state government ── */
POLITICAL_ENTITIES.state_government = { ...STATE_GOVERNMENT_ENTITY, role: null, constituency: null, district: null, derived: false };
POLITICAL_ENTITIES.union_government = { ...UNION_GOVERNMENT_ENTITY, role: null, constituency: null, district: null, derived: false };

/* ── government schemes and flagship projects ───────────────────────
 *
 * WHY THESE ARE ENTITIES
 * A post can be squarely about this government without naming a single person
 * ("Talliki Vandanam money still not credited"). Without these entries Stage 2
 * finds ZERO entities, the stance engine has no camp to attach anything to,
 * and the post scores `unrelated` — invisible to every dashboard.
 *
 * ALIGNMENT IS `ally` BUT PRIORITY IS DELIBERATELY LOW (55).
 * A scheme belongs to the government that runs it, and Jana Sena is in that
 * government, so criticism of the scheme is criticism of the client's side.
 * But a scheme must never outrank a named leader when deciding `primary_target`.
 *
 * ONLY SCHEMES THIS GOVERNMENT OWNS belong here. Contested ISSUES (Vizag Steel
 * privatisation, special category status, three capitals, Kapu reservation)
 * are not schemes: filing them under `ally` would score every protest about
 * them as an attack on the protesters' own side. They are handled by the
 * civic/topic lexicons instead. YSRCP-era schemes (Amma Vodi, Navaratnalu,
 * volunteers) are the opposition's record and are not listed.
 *
 * The canonical names are also keys in politicalReportService (SCHEME_OWNER,
 * NOT_A_SCHEME) — rename both together.
 */
const GOVERNMENT_SCHEMES = {
    // The Super Six — the coalition's 2024 manifesto promise, as an umbrella.
    'scheme-super-six': {
        canonical: 'Super Six Schemes',
        aliases: ['super six', 'super 6', 'super six schemes', 'super six guarantees', '#supersix', '#super6', 'సూపర్ సిక్స్', 'సూపర్ 6', 'సూపర్ సిక్స్ పథకాలు'],
    },
    'scheme-talliki-vandanam': {
        canonical: 'Talliki Vandanam (₹15,000 a year per school-going child, paid to the mother)',
        aliases: ['talliki vandanam', 'thalliki vandanam', 'talliki vandhanam', '#tallikivandanam', 'తల్లికి వందనం'],
    },
    'scheme-annadata-sukhibhava': {
        canonical: 'Annadata Sukhibhava (farmer income support)',
        aliases: ['annadata sukhibhava', 'annadatha sukhibhava', 'annadata sukhibava', '#annadatasukhibhava', 'అన్నదాత సుఖీభవ'],
    },
    'scheme-deepam': {
        canonical: 'Deepam-2 (three free LPG cylinders a year)',
        aliases: ['deepam 2', 'deepam-2', 'deepam scheme', 'deepam 2.0', 'దీపం 2', 'దీపం పథకం'],
    },
    'scheme-stree-shakti': {
        canonical: 'Stree Shakti (free bus travel for women)',
        aliases: ['stree shakti', 'sthree shakti', 'stree sakthi', '#streeshakti', 'స్త్రీ శక్తి', 'స్త్రీ శక్తి పథకం'],
    },
    'scheme-ntr-bharosa': {
        canonical: 'NTR Bharosa Pensions',
        aliases: ['ntr bharosa', 'ntr bharosa pension', 'ntr bharosa pensions', 'ntr pensions', 'ఎన్టీఆర్ భరోసా', 'ఎన్టీఆర్ భరోసా పింఛన్లు', 'ఎన్టీఆర్ భరోసా పెన్షన్లు'],
    },
    'scheme-anna-canteens': {
        canonical: 'Anna Canteens',
        aliases: ['anna canteen', 'anna canteens', 'అన్న క్యాంటీన్', 'అన్న క్యాంటీన్లు'],
    },
    'scheme-mega-dsc': {
        canonical: 'Mega DSC (teacher recruitment)',
        aliases: ['mega dsc', 'మెగా డీఎస్సీ'],
    },
    // Jana Sena's own department (Panchayat Raj & Rural Development, Deputy CM).
    'scheme-palle-panduga': {
        canonical: 'Palle Panduga (village development works)',
        aliases: ['palle panduga', 'palle pandaga', 'pallepanduga', '#pallepanduga', 'పల్లె పండుగ'],
    },
    'scheme-amaravati': {
        canonical: 'Amaravati Capital',
        aliases: ['amaravati capital', 'amaravati works', 'amaravati construction', 'capital amaravati', 'అమరావతి రాజధాని', 'రాజధాని అమరావతి'],
    },
    'scheme-polavaram': {
        canonical: 'Polavaram Project',
        aliases: ['polavaram project', 'polavaram irrigation project', 'polavaram works', 'పోలవరం ప్రాజెక్టు', 'పోలవరం ప్రాజెక్ట్'],
    },
};

// Schemes run by a JSP minister: Deepam-2 (Food & Civil Supplies, Nadendla
// Manohar) and Palle Panduga (Panchayat Raj, Deputy CM Pawan Kalyan).
const CLIENT_OWNED_SCHEMES = new Set(['scheme-deepam', 'scheme-palle-panduga']);

for (const [key, scheme] of Object.entries(GOVERNMENT_SCHEMES)) {
    POLITICAL_ENTITIES[key] = {
        canonical: scheme.canonical,
        type: 'scheme',
        party: OUR_PARTY.id,
        role: null,
        constituency: null,
        district: null,
        scope: 'state',
        alignment: 'ally',
        priority: 55,
        derived: false,
        // Run by a Jana Sena minister's department? Only those count as the
        // client's own record in the stance engine; the rest are coalition
        // (TDP-run) schemes and score neutral, like TDP itself.
        client_owned: CLIENT_OWNED_SCHEMES.has(key),
        aliases: [...new Set(scheme.aliases.map((a) => String(a).toLowerCase().trim()).filter(Boolean))],
    };
}

/* ─── alias indexes ─────────────────────────────────────────────────── */

/**
 * Minimum alias length. Anything shorter is dropped entirely — a 1-2 character
 * alias matches inside half the words in the language and would poison every
 * downstream resolution.
 */
const MIN_ALIAS_LEN = 3;

/**
 * Build alias → [entityKey, ...]. Unlike a first-writer-wins map this keeps
 * EVERY entity claiming an alias, so the resolver can tell a unique match from
 * an ambiguous one (surnames like "naik" are shared by many entities) and lower
 * its confidence accordingly.
 */
const buildAliasCandidates = () => {
    const candidates = {};

    for (const [key, ent] of Object.entries(POLITICAL_ENTITIES)) {
        for (const alias of ent.aliases || []) {
            const normalized = String(alias).toLowerCase().trim();
            if (normalized.length < MIN_ALIAS_LEN) continue;
            if (!candidates[normalized]) candidates[normalized] = [];
            if (!candidates[normalized].includes(key)) candidates[normalized].push(key);
        }
    }

    // Higher-priority entities first, so ALIAS_INDEX's "primary" answer for an
    // ambiguous alias is the most salient claimant.
    for (const keys of Object.values(candidates)) {
        keys.sort((a, b) => (POLITICAL_ENTITIES[b]?.priority || 0) - (POLITICAL_ENTITIES[a]?.priority || 0));
    }

    return candidates;
};

const ALIAS_CANDIDATES = buildAliasCandidates();

/**
 * Backward-compatible primary alias index: `[{ alias, entityKey, candidates,
 * ambiguous }]`, sorted longest-alias-first so multi-word matches win over
 * shorter substrings.
 */
const buildAliasIndex = () => {
    const entries = [];

    for (const [alias, entityKeys] of Object.entries(ALIAS_CANDIDATES)) {
        const primaryEntity = entityKeys[0];
        if (!primaryEntity) continue;
        entries.push({
            alias,
            entityKey: primaryEntity,
            candidates: [...entityKeys],
            ambiguous: entityKeys.length > 1,
        });
    }

    entries.sort((a, b) => b.alias.length - a.alias.length);
    return entries;
};

const ALIAS_INDEX = buildAliasIndex();

const resolveAliasCandidates = (alias) => {
    const normalized = String(alias || '').toLowerCase().trim();
    if (!normalized) return [];
    return (ALIAS_CANDIDATES[normalized] || []).map((key) => ({
        entityKey: key,
        entity: POLITICAL_ENTITIES[key] || null,
    }));
};

/**
 * Short ASCII aliases need a word boundary, otherwise 'bjp' matches inside
 * 'bjpsupporter' and — worse — 'inc' matches inside 'incident', 'increase',
 * 'including', and 'aap' inside 'aapka'. Non-ASCII aliases (Devanagari) are
 * exempt: those scripts do not use ASCII word characters.
 */
const SHORT_ALIAS_MAX_LEN = 4;
const isShortAsciiAlias = (alias) => alias.length <= SHORT_ALIAS_MAX_LEN && /^[a-z0-9]+$/.test(alias);

/**
 * Phrases in which an alias is NOT the politician/party. They are blanked out
 * before the alias is looked for, so the alias can still match elsewhere in
 * the same text.
 *   inc   — the company suffix ("Apple Inc.")
 *   aap   — Hindi "aap" = "you" (aap ka, aap log …)
 *   modi  — other well-known Modis
 *   raman singh — namesakes are common; kept, but only as the full name
 */
const ALIAS_BLOCKED_CONTEXTS = {
    // "Apple Inc.", "Acme, Inc", "Foo Inc Ltd": the company suffix, not the party.
    inc: /\binc\.|, ?inc\b|\binc\.? ?(ltd|limited|corp|corporation)\b/g,
    // "YSR Congress" is the YSRCP, not the Congress party.
    congress: /\bysr ?congress\b|yuvajana sramika rythu congress/g,
    'కాంగ్రెస్': /వైఎస్(సా|ఆ)ర్ కాంగ్రెస్/g,
    aap: /\baap (ka|ki|ke|kaise|kaisa|log|logon|bhi|se|ko|hi|sab|sabhi|kya|jaise|jaisa|apne|par|toh|to|bolo|batao|dekho|suno|sahi)\b/g,
    modi: /\b(lalit|nirav|mehul|sushil|sameer|nilesh) modi\b/g,
    'मोदी': /(ललित|नीरव|मेहुल) मोदी/g,
};

/**
 * Aliases that are also everyday words and only mean the party when written
 * in capitals: "aap" is Hindi/Hinglish for "you" ("aap doobe rahiye"), while
 * the party is written "AAP". Checked against the ORIGINAL-case text.
 */
const CASE_SENSITIVE_ALIASES = {
    aap: /(^|[^A-Za-z0-9_])AAP([^A-Za-z0-9_]|$)/,
};

const aliasOccursIn = (haystackLower, alias, rawText = null) => {
    if (!haystackLower.includes(alias)) return false;
    if (CASE_SENSITIVE_ALIASES[alias] && rawText != null) return CASE_SENSITIVE_ALIASES[alias].test(rawText);
    const blocker = ALIAS_BLOCKED_CONTEXTS[alias];
    if (blocker) {
        haystackLower = haystackLower.replace(blocker, ' ');
        if (!haystackLower.includes(alias)) return false;
    }
    if (/[^ -]/.test(alias)) {
        // Indic aliases must START a word, or a short name matches inside a
        // longer word. The END is left open on purpose — Telugu and Hindi
        // attach case suffixes to names (పవన్ కళ్యాణ్‌కు, జగన్‌పై).
        const LETTER = /[\p{L}\p{M}\p{N}]/u;
        for (let i = haystackLower.indexOf(alias); i >= 0; i = haystackLower.indexOf(alias, i + 1)) {
            if (i === 0 || !LETTER.test(haystackLower[i - 1])) return true;
        }
        return false;
    }
    if (!isShortAsciiAlias(alias)) return true;
    return new RegExp(`(?:^|[^a-z0-9_])${alias}(?:[^a-z0-9_]|$)`, 'i').test(haystackLower);
};

/**
 * Find every roster alias occurring in `text`, longest first.
 *
 * Used as a candidate generator by entityResolver — notably to resolve the
 * LLM's own (already translated) actor/target text against the FULL roster.
 *
 * This function does NOT decide the final actor or stance.
 */
const findAliasMatches = (text) => {
    const source = String(text || '').toLowerCase();
    if (!source) return [];

    const matches = [];
    for (const [alias, entityKeys] of Object.entries(ALIAS_CANDIDATES)) {
        if (!aliasOccursIn(source, alias, String(text || ''))) continue;
        matches.push({
            alias,
            entityKeys: [...entityKeys],
            ambiguous: entityKeys.length > 1,
            length: alias.length,
        });
    }

    matches.sort((a, b) => b.length - a.length);
    return matches;
};

/* ─── target universe ───────────────────────────────────────────────── */

/**
 * The "target" is the client leadership the whole sentiment pipeline is
 * measured against: Pawan Kalyan (Deputy Chief Minister, Jana Sena president)
 * and Nadendla Manohar (minister, chairman of the party's Political Affairs
 * Committee). The TDP and BJP are still scored on the same side of the matrix;
 * these are the primary client entities for relevance and display.
 */
const PRIMARY_TARGET_KEY = 'pawan-kalyan';
const SECONDARY_TARGET_KEY = 'nadendla-manohar';

const TARGET_KEYS = new Set([
    PRIMARY_TARGET_KEY,
    SECONDARY_TARGET_KEY,
]);

const isAlly = (key) => POLITICAL_ENTITIES[key]?.alignment === 'ally';
const isOpposition = (key) => POLITICAL_ENTITIES[key]?.alignment === 'opposition';
const isNeutral = (key) => POLITICAL_ENTITIES[key]?.alignment === 'neutral';
const isPrimaryTarget = (key) => TARGET_KEYS.has(key);

const TARGET_ALIASES = [...TARGET_KEYS]
    .flatMap((key) => POLITICAL_ENTITIES[key]?.aliases || [])
    .map((alias) => alias.toLowerCase());

const isNational = (key) => POLITICAL_ENTITIES[key]?.scope === 'national';
const isState = (key) => POLITICAL_ENTITIES[key]?.scope === 'state';
const getEntity = (key) => (key ? POLITICAL_ENTITIES[key] || null : null);

/**
 * Legacy entity keys used by records and UI filters written before the roster
 * used entity ids. Map them forward instead of losing the row.
 */
const LEGACY_ENTITY_KEYS = {
    bsk: PRIMARY_TARGET_KEY,
    bsk_son: SECONDARY_TARGET_KEY,
    jsp_ap: OUR_PARTY.id, janasena: OUR_PARTY.id, // "the client party's machinery"
    modi: 'narendra-modi',
    bjp_national: 'bjp', bjp_ap: 'bjp',
    cbn: 'n-chandrababu-naidu', jagan: 'ys-jagan-mohan-reddy', 'ys-jagan': 'ys-jagan-mohan-reddy',
};

/** Map a possibly-legacy entity key onto its current key. */
const resolveEntityKey = (key) => {
    const k = String(key || '').trim();
    if (!k) return null;
    if (POLITICAL_ENTITIES[k]) return k;
    return LEGACY_ENTITY_KEYS[k] || null;
};

module.exports = {
    POLITICAL_ENTITIES,

    // Alias lookup
    ALIAS_INDEX,
    ALIAS_CANDIDATES,
    resolveAliasCandidates,
    findAliasMatches,
    aliasOccursIn,

    PRIORITY,

    PRIMARY_TARGET_KEY,
    SECONDARY_TARGET_KEY,
    TARGET_KEYS,
    TARGET_ALIASES,

    isAlly,
    isOpposition,
    isNeutral,
    isPrimaryTarget,

    isNational,
    isState,
    getEntity,

    LEGACY_ENTITY_KEYS,
    resolveEntityKey,

    /** Legacy name for the same test, kept so older imports keep working. */
    isBskTarget: isPrimaryTarget,
};
