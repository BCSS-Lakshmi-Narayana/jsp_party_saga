/**
 * ANDHRA PRADESH LOCATION DATABASE — geo detection layer.
 *
 * Built from data/state_geo.json (28 districts in the 1 Jan 2026 frame,
 * incl. Markapuram and Polavaram, each with its official / legacy spellings
 * (Sri Potti Sriramulu Nellore, YSR Kadapa, Dr. B. R. Ambedkar Konaseema,
 * Ananthapuramu) and Telugu / Hindi names; the 688 mandals; towns with
 * Telugu aliases; Amaravati capital villages and other salient places) and
 * data/state_mlas.json (the 175 assembly constituencies).
 *
 * Everything state-specific is read from those two files, except the short
 * ANCHORS and AMBIGUOUS_NAMES lists below.
 */

const GEO = require('../data/state_geo.json');
const MLAS = require('../data/state_mlas.json');

const STATE_NAME = 'Andhra Pradesh';

const lower = (s) => String(s || '').toLowerCase().trim();
const stripReserved = (s) => String(s || '').replace(/\s*\((?:sc|st)\)\s*/i, '').trim();

// Telugu block (U+0C00–U+0C7F). Kannada is U+0C80–U+0CFF and is not used here.
const TELUGU_RX = /[ఀ-౿]/;
// The district's native-script name. state_geo.json carries it as `telugu`
// and, for the shared code that predates this deployment, as `kannada`.
const nativeName = (d) => d.telugu || d.kannada;

/**
 * Every spelling of every district → its canonical name. Posts and geo-tags
 * use official long forms ("Sri Potti Sriramulu Nellore", "YSR Kadapa",
 * "Dr. B. R. Ambedkar Konaseema"), older spellings ("Cuddapah",
 * "Ananthapuramu"), "<name> district", or the Telugu / Hindi name.
 */
const DISTRICT_VARIANTS = (() => {
    const map = {};
    for (const d of GEO.districts) {
        const names = [d.name, nativeName(d), d.hindi, ...(d.aliases || [])].filter(Boolean);
        for (const n of names) {
            map[lower(n)] = d.name;
            if (/[a-z]/i.test(n)) map[`${lower(n)} district`] = d.name;
            else if (TELUGU_RX.test(n)) map[`${lower(n)} జిల్లా`] = d.name;
            else map[`${lower(n)} जिला`] = d.name;
        }
    }
    return map;
})();

const DISTRICTS = Object.keys(DISTRICT_VARIANTS);

/** Normalised key (lower-case alphanumerics, Telugu / Devanagari kept) of a district spelling. */
const districtKey = (v) => String(v || '').toLowerCase().replace(/[\s.\-',/()]/g, '');

/** Variant key → canonical key, e.g. "cuddapah" → "kadapa", "sripottisriramulunellore" → "nellore". */
const DISTRICT_KEY_ALIASES = Object.fromEntries(
    Object.entries(DISTRICT_VARIANTS)
        .map(([variant, canonical]) => [districtKey(variant), districtKey(canonical)])
        .filter(([from, to]) => from !== to),
);

/** Canonical key → display name. */
const DISTRICT_DISPLAY = Object.fromEntries(GEO.districts.map((d) => [districtKey(d.name), d.name]));

/** Any district spelling → its canonical display name ('' when unknown). */
const canonicalDistrict = (v) => DISTRICT_VARIANTS[lower(v)] || DISTRICT_DISPLAY[districtKey(v)] || '';

// Mandals (AP's taluk equivalent): current name, Census 2011 spelling, Telugu name.
const TALUKAS = [...new Set(GEO.talukas
    .flatMap((t) => [t.name, t.census_2011_name, t.telugu])
    .filter(Boolean)
    .map(lower))];

const CONSTITUENCIES = MLAS.map((m) => lower(stripReserved(m.constituency)));

const CITIES_AND_VILLAGES = [
    ...GEO.towns.flatMap((t) => [t.name, ...(t.aliases || [])]).map(lower),
    ...GEO.villages_and_localities.flatMap((v) => [v.name, ...(v.aliases || [])]).map(lower),
    // State references
    'andhra pradesh', 'andhrapradesh', 'andhra', 'state of andhra pradesh', 'govt of andhra pradesh',
    'government of andhra pradesh', 'andhra pradesh government', 'ap government', 'ap govt', 'navyandhra',
    'navyandhra pradesh', 'residual andhra pradesh',
    'ఆంధ్రప్రదేశ్', 'ఆంధ్ర ప్రదేశ్', 'ఆంధ్రప్రదేశ్ ప్రభుత్వం', 'ఏపీ ప్రభుత్వం', 'నవ్యాంధ్ర',
    'आंध्र प्रदेश', 'आंध्रप्रदेश', 'आंध्र प्रदेश सरकार',
];

const ALL_LOCATIONS = new Set();

const addToSet = (arr) => {
    for (const item of arr) {
        const l = lower(item);
        if (l) ALL_LOCATIONS.add(l);
        const clean = l.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
        if (clean) ALL_LOCATIONS.add(clean);
    }
};

addToSet(DISTRICTS);
addToSet(TALUKAS);
addToSet(CONSTITUENCIES);
addToSet(CITIES_AND_VILLAGES);

/** Words that identify an Andhra Pradesh location even inside a longer label.
 * Latin anchors must be whole words. Only names that are unambiguous across
 * India are anchors: Krishna (river, deity, personal name), Godavari (the
 * river runs through Maharashtra and Telangana), Gudur, Atmakur and
 * Ibrahimpatnam (also Telangana mandals), Nagari, Puttur, Alur and Udayagiri
 * (also places in Tamil Nadu, Karnataka and Odisha, or common words) are not.
 * Hindi "अमरावती" is also Amravati, Maharashtra, so only the Latin and Telugu
 * spellings of Amaravati are anchors. */
const ANCHORS = ['andhra pradesh', 'andhrapradesh', 'andhra', 'navyandhra', 'amaravati', 'amaravathi', 'vijayawada', 'bezawada',
    'visakhapatnam', 'vishakhapatnam', 'vizag', 'guntur', 'nellore', 'kurnool', 'kadapa', 'cuddapah', 'tirupati', 'tirumala',
    'rajahmundry', 'rajamahendravaram', 'kakinada', 'anantapur', 'ananthapuramu', 'anantapuramu', 'eluru', 'ongole',
    'srikakulam', 'vizianagaram', 'machilipatnam', 'chittoor', 'nandyal', 'puttaparthi', 'bhimavaram', 'amalapuram',
    'konaseema', 'pithapuram', 'mangalagiri', 'tenali', 'narasaraopet', 'palnadu', 'bapatla', 'markapuram', 'polavaram',
    'rampachodavaram', 'paderu', 'araku', 'anakapalli', 'anakapalle', 'parvathipuram', 'hindupur', 'madanapalle', 'rayachoti',
    'proddatur', 'pulivendula', 'kuppam', 'srisailam', 'simhachalam', 'velagapudi', 'tadepalli', 'rayalaseema', 'uttarandhra',
    'east godavari', 'west godavari', 'krishna district', 'prakasam district', 'ntr district', 'annamayya district',
    'sri sathya sai district', 'alluri sitharama raju district', 'ysr kadapa', 'sri potti sriramulu nellore',
    'ఆంధ్రప్రదేశ్', 'ఆంధ్ర ప్రదేశ్', 'నవ్యాంధ్ర', 'అమరావతి', 'విజయవాడ', 'విశాఖపట్నం', 'విశాఖ', 'గుంటూరు', 'నెల్లూరు',
    'కర్నూలు', 'తిరుపతి', 'తిరుమల', 'రాజమహేంద్రవరం', 'రాజమండ్రి', 'కాకినాడ', 'అనంతపురం', 'ఏలూరు', 'ఒంగోలు',
    'శ్రీకాకుళం', 'విజయనగరం', 'మచిలీపట్నం', 'చిత్తూరు', 'నంద్యాల', 'పుట్టపర్తి', 'భీమవరం', 'అమలాపురం', 'కోనసీమ',
    'పిఠాపురం', 'మంగళగిరి', 'తెనాలి', 'నరసరావుపేట', 'పల్నాడు', 'బాపట్ల', 'మార్కాపురం', 'పోలవరం', 'అనకాపల్లి',
    'హిందూపురం', 'మదనపల్లె', 'పులివెందుల', 'కుప్పం', 'శ్రీశైలం', 'సింహాచలం', 'రాయలసీమ', 'ఉత్తరాంధ్ర',
    'आंध्र प्रदेश', 'आंध्रप्रदेश', 'आंध्र', 'विजयवाड़ा', 'विशाखापत्तनम', 'विशाखापट्टनम', 'तिरुपति', 'तिरुमला', 'गुंटूर',
    'नेल्लोर', 'कुरनूल'];
const ANCHOR_RX = new RegExp(
    `(?<![a-z])(${ANCHORS.filter((a) => /[a-z]/.test(a)).join('|')})(?![a-z])`,
);
const NATIVE_ANCHORS = ANCHORS.filter((a) => !/[a-z]/.test(a));
// A Telugu / Devanagari anchor must not run on into a longer word: a
// following letter or combining mark (vowel sign, virama) continues it.
const NATIVE_WORD_CH = /[\p{L}\p{M}]/u;

/** Andhra Pradesh place names shared with other states or with common words
 * (Telangana mandals of the same name: Atmakur, Gudur, Ibrahimpatnam,
 * Kandukur, Kallur, Kothakota, Narsapur, Ramachandrapuram, Sangam, Chennur;
 * Kota in Rajasthan, Puttur and Alur in Karnataka, Udayagiri in Odisha,
 * Gopalapuram and Kovur near Chennai; Krishna and Nagari as words or
 * personal names; Vemula / Lingala as surnames). They count only when the
 * label also names Andhra Pradesh. */
const AMBIGUOUS_NAMES = new Set(['krishna', 'atmakur', 'gudur', 'ibrahimpatnam', 'kandukur', 'kallur', 'kothakota', 'narsapur',
    'ramachandrapuram', 'sangam', 'chennur', 'kota', 'puttur', 'alur', 'udayagiri', 'gopalapuram', 'kovur', 'nagari', 'nagaram',
    'kothapalle', 'chandragiri', 'devarapalle', 'vemula', 'lingala', 'undi', 'gara', 'jami', 'kalla', 'tada', 'rajam', 'palasa',
    'chintapalle', 'kodur', 'koduru',
    'कृष्णा', 'अमरावती']);

// Telugu case endings are added to the word (గుంటూరు → గుంటూరులో, విజయవాడ →
// విజయవాడకు), sometimes after dropping its final vowel sign (కర్నూలు →
// కర్నూల్లో). So a Telugu anchor also matches as its stem followed by any
// suffix; stems under 4 code points keep the whole-word rule.
const nativeStem = (a) => (TELUGU_RX.test(a) ? a.replace(/[ా-్]$/, '') : null);
const hasNativeAnchor = (l) => NATIVE_ANCHORS.some((a) => {
    const stem = nativeStem(a);
    const suffixOk = Boolean(stem) && [...stem].length >= 4;
    const needle = suffixOk ? stem : a;
    let i = l.indexOf(needle);
    while (i >= 0) {
        const before = l[i - 1];
        const after = l[i + needle.length];
        const startOk = before === undefined || !NATIVE_WORD_CH.test(before);
        if (startOk && (suffixOk || after === undefined || !NATIVE_WORD_CH.test(after))) return true;
        i = l.indexOf(needle, i + 1);
    }
    return false;
});

/**
 * True when a location name belongs to Andhra Pradesh. Used to keep dashboards
 * and filters to in-state places when geo-tagging also picks up other states.
 */
const isStateLocation = (name) => {
    if (!name || typeof name !== 'string') return false;
    const l = lower(name);
    const clean = l.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!AMBIGUOUS_NAMES.has(clean) && (ALL_LOCATIONS.has(l) || ALL_LOCATIONS.has(clean))) return true;
    return ANCHOR_RX.test(l) || hasNativeAnchor(l);
};

/**
 * isStateLocation, plus any exact canonical seat or district name. For values
 * the pipeline itself resolved (detected_location.constituency / district):
 * those are in-state by construction, so an ambiguous-but-real name such as
 * KRISHNA, GUDUR, ATMAKUR or NAGARI must still count. Free text (search
 * queries, raw geo-tags) keeps the strict isStateLocation.
 */
const CANONICAL_SEATS = new Set(CONSTITUENCIES);
const isKnownStateLocation = (name) => {
    if (!name || typeof name !== 'string') return false;
    return isStateLocation(name)
        || CANONICAL_SEATS.has(lower(stripReserved(name)))
        || Boolean(DISTRICT_DISPLAY[districtKey(name)]);
};

const STATE_CENTROID = { lat: GEO.centroid.lat, lng: GEO.centroid.lng };
const STATE_BBOX = GEO.bbox;

module.exports = {
    STATE_NAME,
    DISTRICTS,
    DISTRICT_VARIANTS,
    DISTRICT_KEY_ALIASES,
    DISTRICT_DISPLAY,
    districtKey,
    canonicalDistrict,
    TALUKAS,
    CONSTITUENCIES,
    CITIES_AND_VILLAGES,
    ALL_LOCATIONS,
    STATE_CENTROID,
    STATE_BBOX,
    isStateLocation,
    isKnownStateLocation,
};
