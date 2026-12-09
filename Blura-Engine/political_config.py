"""
Political Saga configuration for Andhra Pradesh — Blura Engine ("JSP Political Watch").
RSS feeds, keywords, category rules — covering Indian national politics,
Andhra Pradesh state politics (NDA coalition government: TDP-led, CM
N. Chandrababu Naidu; Jana Sena Party; BJP — YSRCP and INC in opposition),
and district/town-level news.

The client is the Jana Sena Party (JSP) and its president Pawan Kalyan, Deputy
Chief Minister (Panchayat Raj, Rural Development & Rural Water Supply;
Environment, Forests, Science & Technology) and MLA for Pithapuram. JSP is a
RULING-side party, so government performance is partly the client's own
performance; TDP and BJP are coalition allies, not the client.

Andhra Pradesh's press is Telugu first (Eenadu, Sakshi, Andhra Jyothy, TV9,
NTV, ABN, 10TV, Vaartha …), with an English press led by The Hindu, Deccan
Chronicle, The Hans India and the New Indian Express.

Google News DOES work in Telugu, unlike Kannada (hl=kn silently returned
Hindi in the Karnataka build): hl=te&gl=IN&ceid=IN:te was fetched on
2026-12-08 for every Telugu query below, and every item title came back in
Telugu script (e.g. "పవన్ కళ్యాణ్": 100 items, 100 Telugu; "పిఠాపురం": 100/100;
"సూపర్ సిక్స్": 94/94), newest items dated the same day. Eenadu and Andhra
Jyothy publish no working feed of their own, so Google News Telugu is how their
stories arrive.

Every outlet feed below returned XML with items on 2026-12-08.
Checked and dropped on 2026-12-08 (no working feed): Eenadu (/rss paths return
an empty page), Andhra Jyothy (/rss/feed.xml is frozen at June 2023; section
paths 404), Sakshi section feeds (empty; the site-wide rss.xml works and is
kept), Prajasakti (connection refused), HT Telugu (empty), Samayam Telugu
(404), Gulte (410), ap7am (404), Mirchi9 (403), Hans India section feed (404;
the site-wide feeds.xml works and is kept), The Hindu Tirupati (404), The South
First Andhra section (404; site-wide feed kept), Deccan Herald Andhra section
(empty), Oneindia Telugu AP section (404). TOI has no confirmed AP city feed id.
"""

from urllib.parse import quote_plus

_GN_EN = "https://news.google.com/rss/search?q={q}&hl=en-IN&gl=IN&ceid=IN:en"
_GN_TE = "https://news.google.com/rss/search?q={q}&hl=te&gl=IN&ceid=IN:te"
_GN_HI = "https://news.google.com/rss/search?q={q}&hl=hi&gl=IN&ceid=IN:hi"


def _gn(template, query, source_name, language):
    return {
        "url": template.format(q=quote_plus(query)),
        "source_name": source_name,
        "language": language,
        "follow_redirect": True,
    }


# ── RSS Feeds ──────────────────────────────────────────────────────────────────
# "state_only": True marks outlets whose feed carries only Andhra Pradesh news.
# Their items skip the keyword relevance gate (a local story rarely names a
# party or leader).
RSS_FEEDS = [

    # ── Andhra Pradesh state sections (Telugu / English press) ──────
    {"url": "https://tv9telugu.com/andhra-pradesh/feed", "source_name": "TV9 Telugu – Andhra Pradesh", "language": "te", "state_only": True},
    {"url": "https://ntvtelugu.com/andhra-pradesh-news/feed", "source_name": "NTV Telugu – Andhra Pradesh", "language": "te", "state_only": True},
    {"url": "https://10tv.in/andhra-pradesh/feed", "source_name": "10TV – Andhra Pradesh", "language": "te", "state_only": True},
    {"url": "https://telugu.abplive.com/andhra-pradesh/feed", "source_name": "ABP Desam – Andhra Pradesh", "language": "te", "state_only": True},
    {"url": "https://telugu.asianetnews.com/rss/andhra-pradesh", "source_name": "Asianet News Telugu – Andhra Pradesh", "language": "te", "state_only": True},
    {"url": "https://www.thehindu.com/news/national/andhra-pradesh/feeder/default.rss", "source_name": "The Hindu – Andhra Pradesh", "language": "en", "state_only": True},
    {"url": "https://www.thehindu.com/news/cities/Visakhapatnam/feeder/default.rss", "source_name": "The Hindu – Visakhapatnam", "language": "en", "state_only": True},
    {"url": "https://www.thehindu.com/news/cities/Vijayawada/feeder/default.rss", "source_name": "The Hindu – Vijayawada", "language": "en", "state_only": True},
    {"url": "https://www.newindianexpress.com/states/andhra-pradesh/rssfeed/?id=170&getXmlFeed=true", "source_name": "New Indian Express – Andhra Pradesh", "language": "en", "state_only": True},

    # ── Site-wide and national feeds (AP stories are kept by the relevance filter) ──
    # News18 Telugu's "andhra-pradesh" feed carries lifestyle and Telangana
    # items too, so it is NOT marked state_only.
    {"url": "https://telugu.news18.com/commonfeeds/v1/tel/rss/andhra-pradesh.xml", "source_name": "News18 Telugu", "language": "te"},
    {"url": "https://www.sakshi.com/rss.xml", "source_name": "Sakshi", "language": "te"},
    {"url": "https://www.vaartha.com/feed/", "source_name": "Vaartha", "language": "te"},
    {"url": "https://tv9telugu.com/feed", "source_name": "TV9 Telugu", "language": "te"},
    {"url": "https://ntvtelugu.com/feed", "source_name": "NTV Telugu", "language": "te"},
    {"url": "https://10tv.in/feed", "source_name": "10TV Telugu", "language": "te"},
    {"url": "https://telugu.oneindia.com/rss/feeds/telugu-news-fb.xml", "source_name": "Oneindia Telugu", "language": "te"},
    {"url": "https://www.bigtvlive.com/feed", "source_name": "BIG TV Telugu", "language": "te"},
    {"url": "https://www.telugu360.com/feed/", "source_name": "Telugu360", "language": "te"},
    {"url": "https://www.greatandhra.com/rss", "source_name": "Great Andhra", "language": "en"},
    {"url": "https://www.deccanchronicle.com/google_feeds.xml", "source_name": "Deccan Chronicle", "language": "en"},
    {"url": "https://www.thehansindia.com/feeds.xml", "source_name": "The Hans India", "language": "en"},
    {"url": "https://thesouthfirst.com/feed/", "source_name": "The South First", "language": "en"},
    {"url": "https://feeds.feedburner.com/ndtvnews-india-news", "source_name": "NDTV India", "language": "en"},
    {"url": "https://timesofindia.indiatimes.com/rssfeedstopstories.cms", "source_name": "Times of India Top Stories", "language": "en"},
    {"url": "https://www.thehindu.com/news/national/feeder/default.rss", "source_name": "The Hindu National", "language": "en"},
    {"url": "https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml", "source_name": "Hindustan Times India", "language": "en"},

    # ── Google News — English ──────────────────────────────────────
    _gn(_GN_EN, "Pawan Kalyan", "Google News – Pawan Kalyan", "en"),
    _gn(_GN_EN, "\"Jana Sena\" OR Janasena", "Google News – Jana Sena", "en"),
    _gn(_GN_EN, "Pithapuram -price -\"on road\"", "Google News – Pithapuram", "en"),
    _gn(_GN_EN, "\"Nadendla Manohar\" OR \"Kandula Durgesh\" OR Nagababu", "Google News – JSP ministers", "en"),
    _gn(_GN_EN, "Andhra Pradesh politics", "Google News – Andhra Pradesh Politics", "en"),
    _gn(_GN_EN, "\"Chandrababu Naidu\" OR \"CM Naidu\"", "Google News – Chandrababu Naidu", "en"),
    _gn(_GN_EN, "\"Nara Lokesh\"", "Google News – Nara Lokesh", "en"),
    _gn(_GN_EN, "\"Andhra Pradesh government\" OR \"AP government\"", "Google News – AP Government", "en"),
    _gn(_GN_EN, "Andhra Pradesh cabinet OR \"Andhra Pradesh assembly\"", "Google News – AP Cabinet / Assembly", "en"),
    _gn(_GN_EN, "\"Super Six\" Andhra OR \"Talliki Vandanam\" OR \"Annadata Sukhibhava\" OR \"Stree Shakti\"", "Google News – Super Six", "en"),
    _gn(_GN_EN, "\"Palle Panduga\" OR \"Panchayat Raj\" Andhra OR \"Jal Jeevan\" Andhra", "Google News – PR&RD (Deputy CM)", "en"),
    _gn(_GN_EN, "YSRCP OR \"Jagan Mohan Reddy\"", "Google News – YSRCP / Jagan", "en"),
    _gn(_GN_EN, "\"BJP Andhra\" OR \"Andhra Pradesh BJP\"", "Google News – BJP Andhra Pradesh", "en"),
    _gn(_GN_EN, "\"YS Sharmila\" OR APCC", "Google News – AP Congress", "en"),
    _gn(_GN_EN, "Amaravati capital OR Polavaram project", "Google News – Amaravati / Polavaram", "en"),

    # ── Google News — Telugu edition (verified 2026-12-08: titles in Telugu) ──
    _gn(_GN_TE, "పవన్ కళ్యాణ్", "Google News (te) – Pawan Kalyan", "te"),
    _gn(_GN_TE, "జనసేన", "Google News (te) – Janasena", "te"),
    _gn(_GN_TE, "పిఠాపురం", "Google News (te) – Pithapuram", "te"),
    _gn(_GN_TE, "చంద్రబాబు", "Google News (te) – Chandrababu", "te"),
    _gn(_GN_TE, "జగన్", "Google News (te) – Jagan", "te"),
    _gn(_GN_TE, "సూపర్ సిక్స్", "Google News (te) – Super Six", "te"),
    _gn(_GN_TE, "ఆంధ్రప్రదేశ్ ప్రభుత్వం", "Google News (te) – AP Government", "te"),
    _gn(_GN_TE, "కూటమి ప్రభుత్వం", "Google News (te) – Coalition Government", "te"),

    # ── Google News — Hindi (national Hindi press on Pawan Kalyan) ──
    _gn(_GN_HI, "पवन कल्याण", "Google News (hi) – Pawan Kalyan", "hi"),
]

# ── Per-district coverage (all 28 districts) ─────────────────────────────────
# One English and one Telugu Google News query per district. The canonical
# district MUST match constituencymasters.district exactly, so the backend can
# map it to constituencies. AP has 28 districts since 31 Dec 2025: Markapuram
# (from Prakasam) and Polavaram (HQ Rampachodavaram, from Alluri Sitharama Raju)
# were added (ThePrint, 30 Dec 2025); YSR district was renamed "YSR Kadapa" by
# G.O.Ms.170 of 26 May 2025; Annamayya's HQ moved to Madanapalle. Polavaram
# DISTRICT is not the Polavaram assembly seat (JSP, Eluru district) — the query
# pins "district" / Rampachodavaram. Ambiguous names (Krishna, Prakasam, NTR,
# Guntur as a surname) carry "district" or the HQ town; the negative terms drop
# car-price, air-quality and weather pages.
# (canonical district, English query, Telugu query)
DISTRICTS = [
    ("Srikakulam", "Srikakulam", "శ్రీకాకుళం జిల్లా"),
    ("Vizianagaram", "Vizianagaram", "విజయనగరం జిల్లా"),
    ("Parvathipuram Manyam", "\"Parvathipuram Manyam\" OR Parvathipuram", "పార్వతీపురం మన్యం జిల్లా"),
    ("Alluri Sitharama Raju", "\"Alluri Sitarama Raju district\" OR \"ASR district\" OR Paderu", "అల్లూరి సీతారామరాజు జిల్లా"),
    ("Visakhapatnam", "Visakhapatnam OR Vizag", "విశాఖపట్నం"),
    ("Anakapalli", "Anakapalli", "అనకాపల్లి జిల్లా"),
    ("Kakinada", "Kakinada OR Pithapuram", "కాకినాడ జిల్లా"),
    ("East Godavari", "\"East Godavari\" OR Rajamahendravaram OR Rajahmundry", "తూర్పు గోదావరి జిల్లా"),
    ("Dr. B. R. Ambedkar Konaseema", "Konaseema OR Amalapuram", "కోనసీమ జిల్లా"),
    ("Polavaram", "\"Polavaram district\" OR Rampachodavaram", "పోలవరం జిల్లా"),
    ("Eluru", "Eluru", "ఏలూరు జిల్లా"),
    ("West Godavari", "\"West Godavari\" OR Bhimavaram", "పశ్చిమ గోదావరి జిల్లా"),
    ("Krishna", "\"Krishna district\" OR Machilipatnam", "కృష్ణా జిల్లా"),
    ("NTR", "\"NTR district\" OR Vijayawada", "ఎన్టీఆర్ జిల్లా"),
    ("Guntur", "\"Guntur district\" OR \"Guntur city\" OR Tenali OR Mangalagiri", "గుంటూరు జిల్లా"),
    ("Palnadu", "Palnadu OR Narasaraopet", "పల్నాడు జిల్లా"),
    ("Bapatla", "Bapatla OR Chirala", "బాపట్ల జిల్లా"),
    ("Prakasam", "\"Prakasam district\" OR Ongole", "ప్రకాశం జిల్లా"),
    ("Markapuram", "Markapuram OR Kanigiri", "మార్కాపురం జిల్లా"),
    ("Sri Potti Sriramulu Nellore", "Nellore", "నెల్లూరు జిల్లా"),
    ("Kurnool", "Kurnool", "కర్నూలు జిల్లా"),
    ("Nandyal", "Nandyal", "నంద్యాల జిల్లా"),
    ("Ananthapuramu", "Anantapur OR Ananthapuramu", "అనంతపురం జిల్లా"),
    ("Sri Sathya Sai", "\"Sri Sathya Sai district\" OR Puttaparthi OR Hindupur", "శ్రీ సత్యసాయి జిల్లా"),
    ("YSR Kadapa", "Kadapa OR Proddatur OR Pulivendula", "కడప జిల్లా"),
    ("Annamayya", "\"Annamayya district\" OR Madanapalle OR Rayachoti", "అన్నమయ్య జిల్లా"),
    ("Tirupati", "\"Tirupati district\" OR Tirupati OR Srikalahasti", "తిరుపతి జిల్లా"),
    ("Chittoor", "Chittoor OR Kuppam", "చిత్తూరు జిల్లా"),
]

_DISTRICT_NEG_EN = " -price -\"on road\" -AQI -\"air quality\" -weather"


def _district_feeds(canonical, query_en, query_te):
    return [
        {**_gn(_GN_EN, query_en + _DISTRICT_NEG_EN, f"AP District – {canonical}", "en"), "district": canonical},
        {**_gn(_GN_TE, query_te, f"AP District (te) – {canonical}", "te"), "district": canonical},
    ]


for _canonical, _en, _te in DISTRICTS:
    RSS_FEEDS += _district_feeds(_canonical, _en, _te)

# Fetch regional-language (Telugu) and district feeds FIRST each cycle. A
# single run can be slow, so front-loading them guarantees that coverage is
# collected even if a run doesn't get through every English national feed.
# Python's sort is stable, so order within each group is preserved.
PRIORITY_LANGUAGES = ("te",)
RSS_FEEDS.sort(key=lambda f: 0 if (f.get('language') in PRIORITY_LANGUAGES or f.get('district')) else 1)

# ── Relevance filter keywords (any 1 match = relevant) ───────────────────────
# Used only when the rsskeywords collection in MongoDB is empty — the backend
# seeds and manages that collection. Full names only: bare names such as
# "Reddy", "Naidu", "Rao" or "Pawan" alone are shared by millions. Telugu
# aliases match as substrings that start a word, so stems are used where a case
# suffix changes the ending (పిఠాపురం → పిఠాపురానికి: stem పిఠాపుర). Zero-width
# non-joiners, which Telugu newspapers put after a final virama ("పవన్‌ కళ్యాణ్"),
# are removed from the text before matching (political_rss._fold).
POLITICAL_RELEVANCE_KEYWORDS = [
    # Jana Sena Party (client)
    "pawan kalyan", "pawankalyan", "deputy cm pawan", "dy cm pawan", "power star pawan", "janasena", "jana sena",
    "jsp", "janasainik", "janasainiks", "jana sainik", "nadendla manohar", "kandula durgesh", "nagababu",
    "naga babu", "konidela", "vallabhaneni balashowry", "balashowry", "tangella uday srinivas", "uday srinivas",
    "bolisetty srinivas", "pantham nanaji", "arava sridhar", "arava sreedhar", "lokam naga madhavi",
    "konathala ramakrishna", "panchakarla ramesh babu", "mandali buddha prasad", "arani srinivasulu",
    "chirri balaraju", "deva varaprasad", "giddi satyanarayana", "bathula balaramakrishna",
    "bommidi narayana nayakar", "pulaparthi ramanjaneyulu", "patsamatla dharmaraju", "sundarapu vijay kumar",
    "nimmaka jaya krishna", "vamsi krishna srinivas",
    # Coalition partners (allies)
    "chandrababu naidu", "chandrababu", "cbn", "nara lokesh", "lokesh", "tdp", "telugu desam",
    "bjp andhra", "andhra pradesh bjp", "purandeswari", "pvn madhav", "nda alliance", "kutami",
    "coalition government", "svsn varma",
    # Opposition
    "jagan mohan reddy", "ys jagan", "y.s. jagan", "jagan", "ysrcp", "ysr congress", "ycp",
    "botcha satyanarayana", "sajjala ramakrishna reddy", "ambati rambabu", "perni nani", "kodali nani",
    "rk roja", "vanga geetha", "mithun reddy", "peddireddy", "vijayasai reddy", "sharmila", "ys sharmila",
    "apcc", "andhra congress",
    # Telugu names (stems where a suffix changes the ending)
    "పవన్ కళ్యాణ్", "పవన్ కల్యాణ్", "పవన్‌కళ్యాణ్", "డిప్యూటీ సీఎం పవన్", "జనసేన", "జనసైనిక", "జనసేనాని",
    "నాదెండ్ల మనోహర్", "కందుల దుర్గేష్", "నాగబాబు", "బాలశౌరి", "ఉదయ్ శ్రీనివాస్",
    "చంద్రబాబు", "నారా లోకేష్", "లోకేష్", "టీడీపీ", "తెలుగుదేశం", "కూటమి", "బీజేపీ", "పురందేశ్వరి",
    "జగన్", "వైఎస్ జగన్", "వైసీపీ", "వైఎస్సార్‌సీపీ", "వైఎస్ఆర్ కాంగ్రెస్", "షర్మిల", "బొత్స", "సజ్జల",
    "అంబటి రాంబాబు", "పేర్ని నాని", "కొడాలి నాని", "వంగా గీత", "పెద్దిరెడ్డి", "కాంగ్రెస్",
    # Parties, government, institutions
    "andhra pradesh government", "ap government", "ap govt", "andhra government", "andhra pradesh assembly",
    "ap assembly", "andhra pradesh cabinet", "ap cabinet", "andhra pradesh high court", "ap high court",
    "appsc", "apsrtc", "ttd", "amaravati", "andhra pradesh", "andhra",
    "ఆంధ్రప్రదేశ్", "ఏపీ ప్రభుత్వం", "రాష్ట్ర ప్రభుత్వం", "కూటమి ప్రభుత్వం", "ముఖ్యమంత్రి", "ఉప ముఖ్యమంత్రి",
    "డిప్యూటీ సీఎం", "మంత్రివర్గ", "కేబినెట్", "శాసనసభ", "అసెంబ్లీ", "శాసనమండలి", "హైకోర్టు", "ప్రతిపక్ష",
    "पवन कल्याण", "चंद्रबाबू नायडू", "जगन मोहन रेड्डी", "आंध्र प्रदेश",
    # Welfare schemes and live issues
    "super six", "talliki vandanam", "thalliki vandanam", "annadata sukhibhava", "deepam 2", "deepam-2",
    "stree shakti", "free bus travel", "aadabidda nidhi", "nirudyoga bruthi", "unemployment allowance",
    "ntr bharosa", "anna canteen", "mega dsc", "p4 zero poverty", "palle panduga", "adavi thalli bata",
    "amarajeevi jaladhara", "jal jeevan mission", "vb-g ram g", "red book", "polavaram", "banakacherla",
    "vizag steel", "visakhapatnam steel plant", "rinl", "tirupati laddu", "laddu adulteration",
    "local body elections", "bc reservation", "delimitation",
    "సూపర్ సిక్స్", "తల్లికి వందనం", "అన్నదాత సుఖీభవ", "దీపం-2", "దీపం 2", "స్త్రీ శక్తి", "ఉచిత బస్సు", "ఆడబిడ్డ నిధి",
    "నిరుద్యోగ భృతి", "ఎన్టీఆర్ భరోసా", "పింఛన్", "అన్న క్యాంటీన్", "మెగా డీఎస్సీ", "డీఎస్సీ", "పల్లె పండుగ",
    "అడవి తల్లి బాట", "జల్ జీవన్", "రెడ్ బుక్", "అమరావతి", "పోలవర", "బనకచర్ల", "విశాఖ ఉక్కు", "స్టీల్ ప్లాంట్",
    "లడ్డూ కల్తీ", "స్థానిక సంస్థల ఎన్నికల", "సర్పంచ్", "బీసీ రిజర్వేషన్", "నియోజకవర్గాల పునర్విభజన",
]

# ── Category classification keywords ─────────────────────────────────────────
CATEGORY_KEYWORDS = {
    "crime": [
        "crime", "murder", "theft", "robbery", "rape", "assault", "arrested", "gangster", "drug", "drugs",
        "narcotics", "ganja", "smuggling", "red sanders", "fraud", "scam", "kidnap", "extortion", "police", "fir",
        "case registered", "nabbed", "caught", "cyber fraud", "betting app", "corruption", "bribery",
        "embezzlement", "money laundering", "disproportionate assets", "ed raid", "acb raid", "sit probe",
        "నేరం", "హత్య", "దొంగతనం", "దోపిడీ", "అత్యాచారం", "దాడి", "అరెస్ట్", "అరెస్టు", "పోలీస", "ఎఫ్ఐఆర్",
        "మోసం", "గంజాయి", "డ్రగ్స్", "ఎర్రచందనం", "అవినీతి", "కుంభకోణం", "స్కాం", "లంచం", "ఏసీబీ", "సిట్",
        "సైబర్ మోసం",
    ],
    "politics": [
        "politics", "political", "election", "vote", "bjp", "congress", "tdp", "ysrcp", "ycp", "janasena",
        "jana sena", "mla", "mp", "minister", "cabinet", "assembly", "parliament", "rally", "campaign",
        "government", "govt", "chandrababu", "pawan kalyan", "jagan", "lokesh", "lok sabha", "constituency",
        "party", "governance", "opposition", "ruling", "coalition", "alliance", "seat", "candidate", "bypoll",
        "by-election", "zptc", "mptc", "sarpanch", "municipal polls", "local body polls",
        "రాజకీయ", "ఎన్నికల", "ఎన్నిక", "ఓటు", "పోలింగ్", "ఉప ఎన్నిక", "అసెంబ్లీ", "శాసనసభ", "ముఖ్యమంత్రి",
        "మంత్రి", "ఎమ్మెల్యే", "ఎంపీ", "టీడీపీ", "జనసేన", "వైసీపీ", "బీజేపీ", "కాంగ్రెస్", "ప్రభుత్వ",
        "ప్రతిపక్ష", "కూటమి", "సర్పంచ్", "జెడ్పీటీసీ", "ఎంపీటీసీ", "మున్సిపల్", "కార్పొరేటర్", "మేయర్",
    ],
    "development": [
        "development", "infrastructure", "project", "scheme", "highway", "bridge", "railway line", "flyover",
        "metro", "port", "smart city", "industrial", "investment", "data centre", "data center", "ai hub",
        "tender", "mou", "construction", "inaugurate", "launch", "upgrade", "fund released", "foundation stone",
        "mission", "welfare", "yojana", "super six", "talliki vandanam", "annadata sukhibhava", "stree shakti",
        "deepam", "ntr bharosa", "pension", "anna canteen", "palle panduga", "jal jeevan", "drinking water",
        "cc roads", "pm awas", "sewage", "drain", "drainage", "pothole", "road repair", "streetlight",
        "water supply", "polavaram", "amaravati", "capital works",
        "అభివృద్ధి", "పథకం", "పథకాలు", "పనులు", "ప్రారంభోత్సవ", "శంకుస్థాపన", "భూమిపూజ", "పెట్టుబడ",
        "నిధులు", "సూపర్ సిక్స్", "తల్లికి వందనం", "అన్నదాత సుఖీభవ", "స్త్రీ శక్తి", "పింఛన్", "పెన్షన్",
        "అన్న క్యాంటీన్", "పల్లె పండుగ", "తాగునీరు", "రోడ్డు", "రహదారి", "వంతెన", "సీసీ రోడ్",
    ],
    "communal": [
        "communal", "riot", "religious tension", "communal tension", "hate speech", "forced conversion",
        "religious conversion", "conversion", "anti-conversion", "cow slaughter", "moral policing",
        "desecration", "vandalised idol", "vandalized idol", "temple", "mosque", "church", "sanatana",
        "laddu adulteration",
        "మత ఘర్షణ", "మతమార్పిడి", "మత మార్పిడి", "గోవధ", "విద్వేష ప్రసంగ", "విగ్రహ ధ్వంసం", "ఆలయ", "సనాతన",
    ],
    "law_order": [
        "law and order", "law & order", "curfew", "protest", "agitation", "strike", "bandh", "gherao",
        "rasta roko", "section 144", "section 163", "prohibitory orders", "lathi charge", "riot", "unrest",
        "demonstration", "crackdown", "nia", "cbi", "police clash", "stampede", "red book",
        "శాంతిభద్రత", "నిరసన", "ధర్నా", "ఆందోళన", "సమ్మె", "బంద్", "ఘెరావ్", "రాస్తారోకో", "లాఠీచార్జ్",
        "నిషేధాజ్ఞ", "తొక్కిసలాట", "ఉద్రిక్తత", "రెడ్ బుక్",
    ],
}

# ── Andhra Pradesh location mapping (districts and towns with their Telugu and
# press spellings) ─────────────────────────────────────────────────────────────
# Telugu aliases match as substrings that must start a word (see
# political_rss._alias_position), so a stem without the final anusvara catches
# the case forms: పిఠాపుర matches పిఠాపురం / పిఠాపురంలో / పిఠాపురానికి.
# Deliberately absent: bare "krishna" (a deity, a river and a given name — only
# "krishna district" is listed), bare "guntur" Latin stays (no common clash),
# bare "polavaram" maps to the Polavaram PROJECT/seat in Eluru district, not
# the new district (only "polavaram district" and Rampachodavaram map there),
# "kuppa" as a Telugu stem (కుప్పకూలి = "collapsed"), "tuni" in Telugu, and
# "nellore" vs "sri potti sriramulu nellore" (the longer alias wins at the same
# position). "vizianagaram" (AP) is spelt differently from Karnataka's
# "vijayanagara", and Telugu విజయనగర is a different script from Kannada.
LOCATION_KEYWORDS = {
    "Pithapuram": ["pithapuram", "pitapuram", "పిఠాపుర"],
    "Gollaprolu": ["gollaprolu", "గొల్లప్రోలు"],
    "U. Kothapalli": ["u. kothapalli", "u kothapalli", "kothapalli mandal", "యు.కొత్తపల్లి", "యు కొత్తపల్లి"],
    "Uppada": ["uppada", "ఉప్పాడ"],
    "Kakinada": ["kakinada", "కాకినాడ"],
    "Samalkot": ["samalkot", "samarlakota", "సామర్లకోట"],
    "Peddapuram": ["peddapuram", "పెద్దాపుర"],
    "Tuni": ["tuni"],
    "Srikakulam": ["srikakulam", "శ్రీకాకుళ"],
    "Palasa": ["palasa", "పలాస"],
    "Vizianagaram": ["vizianagaram", "విజయనగర"],
    "Nellimarla": ["nellimarla", "నెల్లిమర్ల"],
    "Parvathipuram": ["parvathipuram", "parvatipuram", "పార్వతీపుర"],
    "Palakonda": ["palakonda", "పాలకొండ"],
    "Paderu": ["paderu", "alluri sitharama raju district", "alluri sitarama raju district", "పాడేరు"],
    "Araku": ["araku", "అరకు"],
    "Visakhapatnam": ["visakhapatnam", "vizag", "vishakhapatnam", "gvmc", "విశాఖపట్న", "విశాఖ"],
    "Pendurthi": ["pendurthi", "పెందుర్తి"],
    "Anakapalli": ["anakapalli", "anakapalle", "అనకాపల్లి"],
    "Yelamanchili": ["yelamanchili", "elamanchili", "యలమంచిలి"],
    "Rajamahendravaram": ["rajamahendravaram", "rajahmundry", "rajamundry", "east godavari", "రాజమహేంద్రవర",
                          "రాజమండ్రి", "తూర్పు గోదావరి"],
    "Rajanagaram": ["rajanagaram", "రాజానగర"],
    "Nidadavole": ["nidadavole", "nidadavolu", "నిడదవోలు"],
    "Amalapuram": ["amalapuram", "konaseema", "అమలాపుర", "కోనసీమ"],
    "Razole": ["razole", "రాజోలు"],
    "P. Gannavaram": ["p. gannavaram", "p gannavaram", "పి.గన్నవర"],
    "Rampachodavaram": ["rampachodavaram", "polavaram district", "రంపచోడవర", "పోలవరం జిల్లా"],
    "Polavaram": ["polavaram", "పోలవర"],
    "Eluru": ["eluru", "ఏలూర"],
    "Unguturu": ["unguturu", "ఉంగుటూర"],
    "Bhimavaram": ["bhimavaram", "west godavari", "భీమవర", "పశ్చిమ గోదావరి"],
    "Narasapuram": ["narasapuram", "narsapur", "నరసాపుర"],
    "Tadepalligudem": ["tadepalligudem", "తాడేపల్లిగూడె"],
    "Machilipatnam": ["machilipatnam", "bandar", "krishna district", "మచిలీపట్న", "కృష్ణా జిల్లా"],
    "Avanigadda": ["avanigadda", "అవనిగడ్డ"],
    "Gudivada": ["gudivada", "గుడివాడ"],
    "Vijayawada": ["vijayawada", "bezawada", "ntr district", "విజయవాడ", "బెజవాడ", "ఎన్టీఆర్ జిల్లా"],
    "Amaravati": ["amaravati", "amravati capital", "అమరావతి"],
    "Mangalagiri": ["mangalagiri", "మంగళగిరి"],
    "Tadepalli": ["tadepalli", "తాడేపల్లి"],
    "Guntur": ["guntur", "గుంటూర"],
    "Tenali": ["tenali", "తెనాలి"],
    "Narasaraopet": ["narasaraopet", "palnadu", "నరసరావుపేట", "పల్నాడు"],
    "Macherla": ["macherla", "మాచర్ల"],
    "Gurazala": ["gurazala", "gurajala", "గురజాల"],
    "Bapatla": ["bapatla", "బాపట్ల"],
    "Chirala": ["chirala", "చీరాల"],
    "Ongole": ["ongole", "prakasam district", "ఒంగోల", "ప్రకాశం జిల్లా"],
    "Markapuram": ["markapuram", "markapur", "మార్కాపుర"],
    "Kanigiri": ["kanigiri", "కనిగిరి"],
    "Nellore": ["nellore", "sri potti sriramulu nellore", "నెల్లూర"],
    "Kavali": ["kavali", "కావలి"],
    "Gudur": ["gudur", "గూడూర"],
    "Kurnool": ["kurnool", "కర్నూల"],
    "Adoni": ["adoni", "ఆదోని"],
    "Nandyal": ["nandyal", "నంద్యాల"],
    "Srisailam": ["srisailam", "శ్రీశైల"],
    "Anantapur": ["anantapur", "anantapuram", "ananthapuramu", "అనంతపుర"],
    "Dharmavaram": ["dharmavaram", "ధర్మవర"],
    "Puttaparthi": ["puttaparthi", "sri sathya sai district", "పుట్టపర్తి", "శ్రీ సత్యసాయి జిల్లా"],
    "Hindupur": ["hindupur", "hindupuram", "హిందూపుర"],
    "Kadapa": ["kadapa", "cuddapah", "ysr kadapa", "కడప"],
    "Proddatur": ["proddatur", "proddutur", "ప్రొద్దుటూర"],
    "Pulivendula": ["pulivendula", "పులివెందుల"],
    "Madanapalle": ["madanapalle", "madanapalli", "annamayya district", "మదనపల్లె", "అన్నమయ్య జిల్లా"],
    "Rayachoti": ["rayachoti", "రాయచోటి"],
    "Railway Kodur": ["railway kodur", "railway koduru", "రైల్వే కోడూర"],
    "Tirupati": ["tirupati", "tirupathi", "తిరుపతి"],
    "Tirumala": ["tirumala", "తిరుమల"],
    "Srikalahasti": ["srikalahasti", "sri kalahasti", "శ్రీకాళహస్తి"],
    "Chittoor": ["chittoor", "చిత్తూర"],
    "Kuppam": ["kuppam", "కుప్పం"],
    "Chandragiri": ["chandragiri", "చంద్రగిరి"],
}

# Town -> (district, lat, lng). Approximate town-centre coordinates (±0.05°).
# District names follow the 28-district map (31 Dec 2025). Replace from
# backend/src/data/state_geo.json once the AP geography file lands; None falls
# back to the state centroid. Railway Kodur's district after the Dec 2025
# reorganisation is unverified (Annamayya until then) — check the gazette.
LOCATION_META = {
    "Pithapuram": ("Kakinada", 17.1167, 82.2500),
    "Gollaprolu": ("Kakinada", 17.1550, 82.2800),
    "U. Kothapalli": ("Kakinada", 17.1000, 82.3200),
    "Uppada": ("Kakinada", 17.0830, 82.3330),
    "Kakinada": ("Kakinada", 16.9891, 82.2475),
    "Samalkot": ("Kakinada", 17.0530, 82.1690),
    "Peddapuram": ("Kakinada", 17.0780, 82.1380),
    "Tuni": ("Kakinada", 17.3590, 82.5460),
    "Srikakulam": ("Srikakulam", 18.2949, 83.8938),
    "Palasa": ("Srikakulam", 18.7700, 84.4100),
    "Vizianagaram": ("Vizianagaram", 18.1067, 83.3956),
    "Nellimarla": ("Vizianagaram", 18.1667, 83.4333),
    "Parvathipuram": ("Parvathipuram Manyam", 18.7833, 83.4250),
    "Palakonda": ("Parvathipuram Manyam", 18.6000, 83.7500),
    "Paderu": ("Alluri Sitharama Raju", 18.0833, 82.6667),
    "Araku": ("Alluri Sitharama Raju", 18.3270, 82.8770),
    "Visakhapatnam": ("Visakhapatnam", 17.6868, 83.2185),
    "Pendurthi": ("Visakhapatnam", 17.8167, 83.2000),
    "Anakapalli": ("Anakapalli", 17.6913, 83.0039),
    "Yelamanchili": ("Anakapalli", 17.5500, 82.8500),
    "Rajamahendravaram": ("East Godavari", 17.0005, 81.8040),
    "Rajanagaram": ("East Godavari", 17.0800, 81.9000),
    "Nidadavole": ("East Godavari", 16.9055, 81.6719),
    "Amalapuram": ("Dr. B. R. Ambedkar Konaseema", 16.5787, 82.0061),
    "Razole": ("Dr. B. R. Ambedkar Konaseema", 16.4747, 81.8394),
    "P. Gannavaram": ("Dr. B. R. Ambedkar Konaseema", 16.5660, 81.8940),
    "Rampachodavaram": ("Polavaram", 17.4400, 81.7750),
    "Polavaram": ("Eluru", 17.2479, 81.6432),
    "Eluru": ("Eluru", 16.7107, 81.0952),
    "Unguturu": ("Eluru", 16.8233, 81.4239),
    "Bhimavaram": ("West Godavari", 16.5449, 81.5212),
    "Narasapuram": ("West Godavari", 16.4340, 81.6966),
    "Tadepalligudem": ("West Godavari", 16.8138, 81.5270),
    "Machilipatnam": ("Krishna", 16.1875, 81.1389),
    "Avanigadda": ("Krishna", 16.0214, 80.9180),
    "Gudivada": ("Krishna", 16.4350, 80.9930),
    "Vijayawada": ("NTR", 16.5062, 80.6480),
    "Amaravati": ("Guntur", 16.5150, 80.5160),
    "Mangalagiri": ("Guntur", 16.4300, 80.5680),
    "Tadepalli": ("Guntur", 16.4800, 80.6000),
    "Guntur": ("Guntur", 16.3067, 80.4365),
    "Tenali": ("Guntur", 16.2430, 80.6400),
    "Narasaraopet": ("Palnadu", 16.2346, 80.0493),
    "Macherla": ("Palnadu", 16.4760, 79.4360),
    "Gurazala": ("Palnadu", 16.5770, 79.5650),
    "Bapatla": ("Bapatla", 15.9049, 80.4676),
    "Chirala": ("Bapatla", 15.8238, 80.3522),
    "Ongole": ("Prakasam", 15.5057, 80.0499),
    "Markapuram": ("Markapuram", 15.7352, 79.2697),
    "Kanigiri": ("Markapuram", 15.4050, 79.5080),
    "Nellore": ("Sri Potti Sriramulu Nellore", 14.4426, 79.9865),
    "Kavali": ("Sri Potti Sriramulu Nellore", 14.9130, 79.9940),
    "Gudur": ("Tirupati", 14.1500, 79.8500),
    "Kurnool": ("Kurnool", 15.8281, 78.0373),
    "Adoni": ("Kurnool", 15.6280, 77.2750),
    "Nandyal": ("Nandyal", 15.4786, 78.4836),
    "Srisailam": ("Nandyal", 16.0720, 78.8680),
    "Anantapur": ("Ananthapuramu", 14.6819, 77.6006),
    "Dharmavaram": ("Sri Sathya Sai", 14.4140, 77.7200),
    "Puttaparthi": ("Sri Sathya Sai", 14.1652, 77.8117),
    "Hindupur": ("Sri Sathya Sai", 13.8290, 77.4920),
    "Kadapa": ("YSR Kadapa", 14.4673, 78.8242),
    "Proddatur": ("YSR Kadapa", 14.7502, 78.5481),
    "Pulivendula": ("YSR Kadapa", 14.4222, 78.2253),
    "Madanapalle": ("Annamayya", 13.5503, 78.5029),
    "Rayachoti": ("Annamayya", 14.0592, 78.7516),
    "Railway Kodur": ("Tirupati", 14.1100, 79.2800),
    "Tirupati": ("Tirupati", 13.6288, 79.4192),
    "Tirumala": ("Tirupati", 13.6833, 79.3474),
    "Srikalahasti": ("Tirupati", 13.7500, 79.7000),
    "Chittoor": ("Chittoor", 13.2172, 79.1003),
    "Kuppam": ("Chittoor", 12.7470, 78.3428),
    "Chandragiri": ("Tirupati", 13.5860, 79.3170),
}

# Indic aliases match as substrings that start a word, and Latin aliases as
# whole words, so a few need false continuations blocked: "tuni" must not take
# "tunisia" (whole-word matching already stops that) and విశాఖ must not stand
# for the Hindu month/star name in "విశాఖ నక్షత్రం". "gudur" is also a Telangana
# town (Gudur, Mahabubabad) — accepted: the AP one dominates AP coverage.
ALIAS_BLOCKED_CONTINUATIONS = {
    "విశాఖ": (" నక్షత్ర",),
    "polavaram": (" district",),
    "పోలవర": ("ం జిల్లా",),
    "kadapa": (),
}

STATE_NAME = 'Andhra Pradesh'

# ── Andhra Pradesh centroid (fallback coordinates for towns without their own) ──
STATE_LAT = 15.9129
STATE_LNG = 79.7400
