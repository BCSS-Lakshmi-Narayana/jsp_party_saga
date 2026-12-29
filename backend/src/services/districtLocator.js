/**
 * districtLocator
 * ─────────────────────────────────────────────────────────────────────
 * Last, coarsest placement tier: a post that names no assembly seat but does
 * name an in-state district or town ("Kakinada", "గుంటూరు జిల్లా", "Tenali") is
 * placed at DISTRICT level — `district` + `city` set, `constituency` left
 * empty. Guessing a seat for it would put the post on one MLA's dashboard at
 * random (a capital-city post on one of its four seats); leaving it unplaced
 * would drop it off the district map entirely.
 *
 * Built from the state geo file (districts with Telugu / Hindi names and aliases,
 * towns with aliases). Pure and offline.
 */

const fs = require('fs');
const path = require('path');
const { STATE_NAME, STATE_NAME_NATIVE } = require('../config/deployment');
const { isPlaceIn } = require('../utils/everydayPlaceNames');

const GEO = (() => {
    for (const f of ['state_geo.json', 'goa_geo.json']) {
        const p = path.join(__dirname, '../data', f);
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    return { districts: [], towns: [] };
})();

// Town names that are also common places in other states, or personal names
// and common words. They only count when the post also names the state itself.
// Every spelling of such a place (its Hindi name included) is ambiguous.
// Telangana shares the language and many place names (Gudur, Atmakur,
// Kothapet, Ramachandrapuram and Kondapur are also in or around Hyderabad),
// Puttur and Alur are also in Karnataka, and "kavali" is also the everyday
// Telugu word for "want". These need the state named too.
const AMBIGUOUS = new Set(['kavali', 'కావలి', 'puttur', 'gudur', 'గూడూరు', 'atmakur', 'ఆత్మకూరు', 'nagari',
    'ramachandrapuram', 'kothapeta', 'kothapet', 'rayadurg', 'rayadurgam', 'raidurg', 'alur', 'kondapur', 'kodur',
    'narsapur', 'gandhinagar', 'gandhi nagar', 'rajam', 'kovur', 'madhira']);
// Ambiguous as a token only — the district is named after a person or a river
// ("NTR" is mostly the leader or the actor, "Krishna" a name), so only the
// '… district' and other alias forms place a post.
const AMBIGUOUS_TOKENS = new Set(['ntr', 'ఎన్టీఆర్', 'krishna', 'కృష్ణ', 'कृष्णा', 'prakasam', 'ప్రకాశం',
    'annamayya', 'అన్నమయ్య', 'sri sathya sai', 'sathya sai', 'satya sai', 'సత్యసాయి', 'శ్రీ సత్యసాయి',
    'alluri sitharama raju', 'alluri', 'అల్లూరి', 'అల్లూరి సీతారామరాజు', 'polavaram']);

const lc = (s) => String(s || '').toLowerCase().normalize('NFC');

const NEEDLES = (() => {
    const out = [];
    const add = (token, district, city, ambiguous, town = false) => {
        const t = lc(token).trim();
        if (!t || (/^[a-z .'-]+$/.test(t) && t.replace(/[^a-z]/g, '').length < 4)) return;
        const amb = ambiguous || AMBIGUOUS.has(t) || AMBIGUOUS_TOKENS.has(t);
        out.push({ token: t, district, city, ambiguous: amb, town });
        // Telugu attaches case suffixes straight onto the name (గుంటూరు →
        // గుంటూరులో, కాకినాడ → కాకినాడకు), so a Telugu name of 4+ code points
        // also matches with a suffix after it. Shorter names keep the whole-word
        // rule, or they would match inside unrelated words.
        if (/^[\u0C00-\u0C7F\s]+$/.test(t) && [...t].length >= 4) {
          out.push({ token: t, district, city, ambiguous: amb, town, suffixOk: true });
        }
    };
    for (const d of GEO.districts || []) {
        const amb = AMBIGUOUS.has(lc(d.name));
        for (const n of [d.name, d.telugu, d.kannada, d.hindi, ...(d.aliases || [])]) add(n, d.name, d.hq || d.name, amb);
    }
    for (const t of GEO.towns || []) {
        if (!t.district) continue;
        const amb = AMBIGUOUS.has(lc(t.name));
        for (const n of [t.name, ...(t.aliases || [])]) add(n, t.district, t.name, amb, true);
    }
    // Named localities (Gajuwaka, Mangalagiri, Tirumala …) place a post in their district too.
    for (const v of GEO.villages_and_localities || []) {
        if (!v.district) continue;
        const amb = AMBIGUOUS.has(lc(v.name));
        for (const n of [v.name, ...(v.aliases || [])]) add(n, v.district, v.name, amb, true);
    }
    return out.sort((a, b) => b.token.length - a.token.length);
})();

// A letter or combining mark (Telugu / Devanagari vowel signs included)
// continues a word: 'Tuni' must not match inside 'Tunisia'.
const WORD_CH = /[\p{L}\p{M}\p{N}]/u;
const VILLAGE_PREFIX_RX = /(గ్రామం|గ్రామ|ग्राम|गांव|गाँव|village|gram)\s*$/i;
const STATE_RX = new RegExp([STATE_NAME, STATE_NAME_NATIVE].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

/**
 * → { district, city, matched_token } or null.
 */
const locateDistrict = (text) => {
    const hay = lc(text);
    if (!hay.trim()) return null;
    const namesState = STATE_RX.test(String(text));
    for (const n of NEEDLES) {
        if (n.ambiguous && !namesState) continue;
        if (!isPlaceIn(hay, n.token)) continue;
        let i = hay.indexOf(n.token);
        while (i >= 0) {
            const before = hay[i - 1];
            const after = hay[i + n.token.length];
            // "ग्राम कुम्हारी" is a village that shares a town's name, not the town.
            const village = n.town && VILLAGE_PREFIX_RX.test(hay.slice(Math.max(0, i - 12), i));
            if (!village && (before === undefined || !WORD_CH.test(before)) && (n.suffixOk || after === undefined || !WORD_CH.test(after))) {
                return { district: n.district, city: n.city, matched_token: n.token };
            }
            i = hay.indexOf(n.token, i + 1);
        }
    }
    return null;
};

module.exports = { locateDistrict };
