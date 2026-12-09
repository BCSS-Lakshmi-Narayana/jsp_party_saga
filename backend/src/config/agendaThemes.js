/**
 * agendaThemes — event and policy themes the topic classifier does not
 * separate out, matched on the post text (English, Telugu, romanised Telugu).
 *
 * The classifier files posts under broad topics ("Governance & Administration",
 * "Agriculture & Farmers"). Reviewers ask what the conversation was actually
 * about — the local-body polls, an undelivered Super Six promise, Pawan
 * Kalyan's rural roads, the jobs-fraud case — so these are counted alongside
 * the topics in the client reports (services/politicalReportService). A post
 * can match more than one theme.
 *
 * `issue` groups critical posts into the grievance a reader recognises: the
 * classifier files the same unpaid-allowance complaint under Employment,
 * Pensions & Welfare and Governance, so the report groups criticism by what
 * the post says (theme first, then topic). `owner` is the department that
 * would answer it; Pawan Kalyan's own departments (Panchayat Raj, Rural
 * Development & Rural Water Supply; Environment & Forests) are named as his.
 *
 * Patterns are deliberately specific: a theme that matches everything says
 * nothing. Film-fan noise is a real risk for a film star's party: bare "tiger"
 * (Jr NTR's "Young Tiger"), చిరుత (a Ram Charan film), bare వర్మ (Ram Gopal
 * Varma, a frequent Pawan Kalyan critic) and bare "rebel" (Prabhas) are left
 * out. \b does not work on Telugu script, so short Telugu words are
 * matched with (?<![ఀ-౿]) where a longer word could end in them. Telugu
 * papers put a zero-width non-joiner (U+200C) after a word-final virama
 * ("సూపర్\u200c సిక్స్\u200c"), so multi-word Telugu phrases allow [\u200c\s]* between
 * words. Themes with too few posts are dropped by the report.
 *
 * Researched 2026-12-08 from Oct–Dec 2026 AP news; evidence for each theme is
 * in src/data/tracking_keywords.json.
 */
module.exports = [
    // Municipal (Nov), ZPTC/MPTC (8 Nov) and panchayat polls (26 Nov–2 Dec 2026), and YSRCP's rigging charge.
    { key: 'local_polls', label: 'Local body elections', rx: /local[ -]body (poll|election)|panchayat (poll|election)|municipal (poll|election)|sarpanch|\bZPTC\b|\bMPTC\b|స్థానిక[\u200c\s]*సంస్థల|సర్పంచ్|జెడ్పీటీసీ|ఎంపీటీసీ|పంచాయతీ[\u200c\s]*ఎన్నిక|మున్సిపల్[\u200c\s]*ఎన్నిక/i },
    // High Court quashed the 34% BC quota in local bodies, 1 Oct 2026.
    { key: 'bc_quota', label: 'BC reservation in local bodies', rx: /\bBC (quota|reservation)|34 ?% (BC|quota|reservation)|బీసీ[\u200c\s]*రిజర్వేషన్|బీసీ[\u200c\s]*కోటా/i,
        issue: 'BC reservation', owner: 'BC Welfare and Panchayat Raj departments' },
    // Super Six delivery: the undelivered items (Aadabidda Nidhi, unemployment allowance) and instalment complaints.
    { key: 'super_six', label: 'Super Six schemes', rx: /super ?(six|6)|talliki|thalliki|annadata ?sukhibhava|deepam[ -]?2|stree ?shakti|aadabidda|nirudyoga|unemployment allowance|సూపర్[\u200c\s]*సిక్స్|తల్లికి[\u200c\s]*వందనం|అన్నదాత[\u200c\s]*సుఖీభవ|దీపం[\u200c\s]*-?[\u200c\s]*2|స్త్రీ[\u200c\s]*శక్తి|ఉచిత[\u200c\s]*బస్సు|ఆడబిడ్డ[\u200c\s]*నిధి|నిరుద్యోగ[\u200c\s]*భృతి/i,
        issue: 'Super Six delivery', owner: 'Finance and the scheme departments' },
    { key: 'pensions', label: 'NTR Bharosa pensions', rx: /ntr bharosa|pension|ఎన్టీఆర్[\u200c\s]*భరోసా|పింఛన్|పెన్షన్/i,
        issue: 'Pensions', owner: 'Rural Development (SERP) department' },
    // Pawan Kalyan's departments: Palle Panduga 3.0 (29 Sep 2026), Adavi Thalli Bata 2.0 (11 Oct 2026),
    // Jal Jeevan 2.0 / Amarajeevi Jaladhara (5 Oct 2026), VB-G RAM G (from 1 Jul 2026).
    { key: 'rural_works', label: 'Rural roads, water and jobs (Deputy CM)', rx: /palle ?panduga|adavi ?thalli|jal ?jeevan|amarajeevi|drinking water|\bVB-?G ?RAM ?G\b|nrega|rural roads?|cc roads?|పల్లె[\u200c\s]*పండుగ|అడవి[\u200c\s]*తల్లి|జల్[\u200c\s]*జీవన్|అమరజీవి|తాగునీ|ఉపాధి[\u200c\s]*హామీ|సీసీ[\u200c\s]*రోడ్/i,
        issue: 'Rural roads and drinking water', owner: 'Panchayat Raj, Rural Development & Rural Water Supply (Deputy CM Pawan Kalyan)' },
    { key: 'wildlife', label: 'Forests and wildlife', rx: /elephant|kumki|red sanders|tiger (strays?|spotted|sighting|movement|attack)|leopard|ఏనుగు|కుంకీ|ఎర్రచందనం|పెద్దపులి/i,
        issue: 'Human–wildlife conflict', owner: 'Environment & Forests department (Deputy CM Pawan Kalyan)' },
    { key: 'pithapuram', label: 'Pithapuram constituency', rx: /pithapuram|pitapuram|gollaprolu|uppada|u\.? ?kothapall[ie]|పిఠాపుర|గొల్లప్రోలు|ఉప్పాడ|యు\.?[\u200c\s]*కొత్తపల్లి/i,
        issue: 'Pithapuram', owner: "Deputy CM's office and Kakinada district administration" },
    // Rs 7-cr fake-appointment fraud using the JSP office (FIRs from 11 Nov 2026) and the DSC "scam" charge.
    { key: 'jobs_recruitment', label: 'Jobs, DSC and recruitment fraud', rx: /mega dsc|\bDSC\b|job (scam|fraud)|jobs (scam|fraud)|appointment letters?|20 lakh jobs|డీఎస్సీ|ఉద్యోగాల[\u200c\s]*(పేరుతో|మోసం|స్కాం)|నియామక[\u200c\s]*పత్రా/i,
        issue: 'Jobs and recruitment', owner: 'School Education, HRD and Home (police) departments' },
    { key: 'coalition_friction', label: 'Coalition friction (TDP–JSP)', rx: /seat[- ]sharing|(jana ?sena|tdp|bjp) rebels?\b|alliance dharma|kutami|svsn varma|కూటమి[\u200c\s]*(ధర్మ|పొత్తు)|సీట్ల[\u200c\s]*సర్దుబాటు|రెబల్|ఎస్వీఎస్ఎన్[\u200c\s]*వర్మ|పిఠాపురం[\u200c\s]*వర్మ/i },
    { key: 'amaravati', label: 'Amaravati capital', rx: /amaravati|amravati|land pooling|అమరావతి|ల్యాండ్[\u200c\s]*పూలింగ్|భూ[\u200c\s]*సమీకరణ/i },
    { key: 'polavaram', label: 'Polavaram and river links', rx: /polavaram|banakacherla|nallamala sagar|పోలవర|బనకచర్ల|నల్లమల[\u200c\s]*సాగర్/i,
        issue: 'Polavaram and irrigation', owner: 'Water Resources department' },
    { key: 'vizag_steel', label: 'Visakhapatnam steel plant', rx: /vizag steel|visakhapatnam steel|\bRINL\b|steel plant|విశాఖ[\u200c\s]*ఉక్కు|స్టీల్[\u200c\s]*ప్లాంట్|ఉక్కు[\u200c\s]*కర్మాగార/i,
        issue: 'Visakhapatnam steel plant', owner: 'Union Steel Ministry; state Industries department' },
    // Cyclones Arnab (28 Oct) and Murasu (3 Nov 2026); 388 mandals declared drought-hit (Oct 2026).
    { key: 'cyclone_drought', label: 'Cyclone, drought and crop loss', rx: /cyclone|drought|crop loss|crop damage|తుఫాన|తుపాను|కరువు|పంట[\u200c\s]*నష్ట/i,
        issue: 'Cyclone and drought relief', owner: 'Revenue (Disaster Management) and Agriculture departments' },
    { key: 'temples', label: 'Tirumala laddu, temples and Sanatana', rx: /laddu|\bTTD\b|tirumala|sanatana|లడ్డూ|టీటీడీ|తిరుమల|సనాతన/i },
    { key: 'red_book', label: 'Red Book / political cases', rx: /red ?book|vendetta|liquor scam|రెడ్[\u200c\s]*బుక్|కక్ష[\u200c\s]*సాధింపు|లిక్కర్[\u200c\s]*స్కాం|మద్యం[\u200c\s]*కుంభకోణ/i },
    { key: 'investment', label: 'Investment and AI hub', rx: /investment|data cent(re|er)|ai hub|google (ai|data|hub|investment)|quantum valley|\bMoU\b|పెట్టుబడ|డేటా[\u200c\s]*సెంటర్|క్వాంటం/i },
];
