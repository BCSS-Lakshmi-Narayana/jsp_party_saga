/**
 * Political Data — single source of truth for the Andhra Pradesh political universe.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Client: the Jana Sena Party (JSP) and its president Pawan Kalyan, Deputy
 * Chief Minister of Andhra Pradesh. JSP is a partner in the NDA coalition
 * government led by Chief Minister N. Chandrababu Naidu (TDP), in office since
 * 12 June 2024 (2024: NDA 164 of 175 — TDP 135, JSP 21, BJP 8; YSRCP 11).
 *
 *   OURS ("ours")   : JSP — the client. Its leaders, MLAs, MPs and accounts are
 *                     the client's own voice.
 *   ALLY ("ally")   : TDP and BJP — coalition partners. On OUR side of the
 *                     stance matrix (the engine is binary), but their accounts
 *                     are NOT the client's own voice.
 *   OPPOSITION      : YSRCP (Y. S. Jagan Mohan Reddy), the Congress (APCC
 *                     president Y. S. Sharmila), the Left, and V. Vijayasai
 *                     Reddy's PRP. YSRCP controls the Legislative Council.
 *
 * ⚠ ALIGNMENT IS STATE-SPECIFIC. This codebase was cloned from the Karnataka
 *   build, where the client was the Congress and the BJP the opposition.
 *   Here the BJP and the Union government are allies. Never copy an
 *   alignment table between deployments.
 *
 * MLA SCOPE: only Jana Sena's own MLAs are auto-derived from the roster
 * (TRACKED_MLA_PARTIES). TDP, BJP and YSRCP legislators appear only when they
 * are curated (ministers, office-bearers, opposition leaders).
 *
 * The people live in data/state_leaders.json (generated from the researched
 * staging roster; edit there). Native-script (Telugu) spellings are in each
 * leader's `native_aliases`, plus hand-curated extras in politicalEntities.js
 * `CURATED_ALIASES`.
 *
 * Used by:
 *   - config/politicalEntities.js   (derives the alias/alignment entity graph)
 *   - config/deployment.js          (prompt phrasing of the two camps)
 *   - services/politicalContextService.js (Stage 2 deterministic entity scan)
 *   - services/politicalSentimentService.js (Stage 3 prompt context)
 *   - services/stanceEngine.js      (Stage 4 ally/opposition decision matrix)
 */

const VOTER_PROFILES = require('../data/state_voter_profiles.json');
const LEADERS = require('../data/state_leaders.json');

const normalizeHandle = (h) => String(h || '').trim().replace(/^@/, '').toLowerCase();

/**
 * Verified X / Instagram / Facebook accounts (data/state_leader_handles.json,
 * with status and evidence per handle). Merged into every leader and party
 * below, so a leader is recognised both when a post tags them and when they
 * author it.
 */
const HANDLE_REGISTRY = require('../data/state_leader_handles.json');
const registryHandles = (entries) => (entries || []).map((e) => `@${e.handle}`);
const mergeHandles = (...lists) => {
    const seen = new Set();
    const out = [];
    for (const h of lists.flat()) {
        const k = normalizeHandle(h);
        if (k && !seen.has(k)) { seen.add(k); out.push(h.startsWith('@') ? h : `@${h}`); }
    }
    return out;
};

/** Assembly-constituency key: strips any "(SC)"/"(ST)" reservation suffix and
 *  punctuation, so "Pithapuram" === "PITHAPURAM" and "Kodur (SC)" === "Kodur". */
const acKey = (s) => String(s || '')
    .toLowerCase()
    .replace(/\((?:sc|st)\)/g, '')
    .replace(/[^a-z0-9]/g, '');

const nameKey = (s) => String(s || '')
    .toLowerCase()
    .replace(/\b(?:dr|doctor|sri|smt|shri|capt|captain|adv|engr)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '');

/** Results data spells parties out in full; the roster uses short codes. */
const normalizeParty = (p) => {
    const v = String(p || '').trim();
    if (/^jana\s*sena/i.test(v) || /^jsp$/i.test(v)) return 'JSP';
    if (/^telugu\s*desam/i.test(v) || /^tdp$/i.test(v)) return 'TDP';
    if (/^bharatiya\s*janata/i.test(v)) return 'BJP';
    if (/^yuvajana\s*sramika/i.test(v) || /^ysr\s*congress/i.test(v) || /^(ysrcp|ysrc|ycp)$/i.test(v)) return 'YSRCP';
    if (/^indian\s*national\s*congress/i.test(v) || /^congress$/i.test(v)) return 'INC';
    if (/^communist\s*party\s*of\s*india\s*\(\s*marxist\s*\)/i.test(v) || /^(cpi\s*\(\s*m\s*\)|cpm|cpim)$/i.test(v)) return 'CPI(M)';
    if (/^communist\s*party\s*of\s*india$/i.test(v)) return 'CPI';
    if (/^bahujan\s*samaj/i.test(v)) return 'BSP';
    if (/^parivartan\s*rajniti/i.test(v)) return 'PRP';
    if (/^independent$/i.test(v)) return 'IND';
    return v.toUpperCase();
};

/** The client's own party, and its coalition partners. */
const OUR_PARTY_CODES = ['JSP'];
const ALLY_PARTY_CODES = ['TDP', 'BJP'];

/**
 * 'ours' (JSP) | 'ally' (TDP, BJP) | 'opposition'. Independents have no party
 * alignment of their own, so their side comes from the roster's `alliance`
 * field (NDA = backs the government).
 */
const sideForParty = (party, alliance) => {
    const code = normalizeParty(party);
    if (OUR_PARTY_CODES.includes(code)) return 'ours';
    if (ALLY_PARTY_CODES.includes(code)) return 'ally';
    if (code === 'IND') return /^(nda|tdp|jsp|bjp)/i.test(String(alliance || '').trim()) ? 'ally' : 'opposition';
    return 'opposition';
};

/** Current district of an AC, from the roster (28 districts). */
const DISTRICT_BY_AC = new Map(
    VOTER_PROFILES.map((row) => [acKey(row.constituency), row.district || '']),
);
const districtFor = (constituency, fallback = '') =>
    DISTRICT_BY_AC.get(acKey(constituency)) || fallback;

const tagLeaders = (leaders, party, side) =>
    leaders.map((l) => {
        const handles = mergeHandles(l.handles || [], registryHandles((HANDLE_REGISTRY.people || {})[l.id]),
            ...(l.registry_ids || []).map((rid) => registryHandles((HANDLE_REGISTRY.people || {})[rid])));
        const primary_handle = handles[0] || '';
        const p = l.party || party;
        return {
            ...l,
            district: l.house === 'parliament' ? (l.district || '')
                : (l.constituency ? districtFor(l.constituency, l.district || '') : (l.district || '')),
            party: p,
            side: l.side || side || sideForParty(p),
            handles,
            primary_handle,
            primary_handle_normalized: normalizeHandle(primary_handle),
            handles_normalized: handles.map(normalizeHandle).filter(Boolean),
        };
    });

// ─────────────────────────────────────────────────────────
// PARTIES
// ─────────────────────────────────────────────────────────

const OUR_PARTY = {
    id: 'jsp',
    name: 'JSP',
    full_name: 'Jana Sena Party',
    aliases: ['JSP', 'Janasena', 'Jana Sena', 'Jana Sena Party', 'Janasena Party', 'Glass Tumbler', 'Glass symbol', 'జనసేన', 'జనసేన పార్టీ'],
    alliance: 'NDA',
    role: 'ruling coalition partner',
    in_power: true,
    state: 'Andhra Pradesh',
    chief: 'Pawan Kalyan',
    state_president: 'Pawan Kalyan',
    symbol: 'Glass Tumbler',
    handles: ['@JanaSenaParty'],
};

/** Coalition partners in the NDA government of Andhra Pradesh. */
const ALLY_PARTIES = [
    {
        id: 'tdp',
        name: 'TDP',
        full_name: 'Telugu Desam Party',
        aliases: ['TDP', 'Telugu Desam', 'Telugu Desam Party', 'TeluguDesam', 'Cycle party', 'టీడీపీ', 'తెలుగుదేశం'],
        alliance: 'NDA',
        role: 'leads the coalition government',
        handles: ['@JaiTDP'],
    },
    {
        id: 'bjp',
        name: 'BJP',
        full_name: 'Bharatiya Janata Party',
        aliases: ['BJP', 'BJP Andhra Pradesh', 'AP BJP', 'Bharatiya Janata Party', 'Bharatiya Janta Party', 'Lotus party', 'బీజేపీ', 'భాజపా'],
        alliance: 'NDA',
        role: 'coalition partner; leads the Union government',
        handles: ['@BJP4Andhra'],
    },
];

// ─────────────────────────────────────────────────────────
// CURATED PEOPLE — data/state_leaders.json
// Handles come from the verified registry (state_leader_handles.json).
// Empty is better than guessed — a wrong handle silently mis-attributes
// every post from it.
// ─────────────────────────────────────────────────────────
const _CABINET_RAW = LEADERS.cabinet;                       // Naidu ministry: TDP 21, JSP 3, BJP 1
const _PRESIDING_OFFICERS_RAW = LEADERS.presiding_officers; // Speaker, Deputy Speaker (TDP)
const _PARTY_ORG_RAW = LEADERS.party_org;                   // JSP organisation + JSP MLAs/MPs, TDP and BJP state leaders
const _OPPOSITION_RAW = LEADERS.opposition;                 // YSRCP, APCC, Council presiding officers (YSRCP), PRP
const _NATIONAL_ALLY_RAW = LEADERS.national_ally;
const _NATIONAL_OPPOSITION_RAW = LEADERS.national_opposition;
// MPs not already curated above. `house: 'parliament'` keeps an MP from
// shadowing an MLA whose AC shares the seat's name (Kakinada, Guntur, Kurnool…).
const _MPS_RAW = LEADERS.mps;

// ─────────────────────────────────────────────────────────
// AUTO-DERIVED MLA ROSTER — sitting JSP MLAs not curated above.
// Source: data/state_voter_profiles.json. Only the client's own MLAs are
// tracked (decision of 8 Dec 2026); vacant seats (mla null) are skipped.
// ─────────────────────────────────────────────────────────
const TRACKED_MLA_PARTIES = new Set(['JSP']);

const ALL_CURATED_RAW = [
    ..._CABINET_RAW, ..._PRESIDING_OFFICERS_RAW, ..._PARTY_ORG_RAW, ..._OPPOSITION_RAW,
];

const CURATED_AC_KEYS = new Set(ALL_CURATED_RAW.filter((l) => l.house !== 'parliament').map((l) => acKey(l.constituency)).filter(Boolean));
const CURATED_NAME_KEYS = new Set(
    ALL_CURATED_RAW
        .flatMap((l) => [l.name, l.shortName, ...(l.aliases || [])])
        .map(nameKey)
        .filter(Boolean),
);

const reversedName = (name) => {
    const parts = String(name || '').trim().split(/\s+/);
    if (parts.length !== 2) return null;
    return `${parts[1]} ${parts[0]}`;
};

const tidyName = (raw) => {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s || /[a-z]/.test(s)) return s;
    return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
};

const buildDerivedMlas = () => {
    const out = [];
    const seenNameKeys = new Set();

    for (const row of VOTER_PROFILES) {
        const mla = row && row.mla;
        if (!mla || !mla.name) continue;
        const party = normalizeParty(mla.party);
        if (!TRACKED_MLA_PARTIES.has(party)) continue;

        const ac = acKey(row.constituency);
        const nk = nameKey(mla.name);

        if (CURATED_AC_KEYS.has(ac) || CURATED_NAME_KEYS.has(nk)) continue;
        if (seenNameKeys.has(`${nk}|${party}`)) continue;
        seenNameKeys.add(`${nk}|${party}`);

        const cleanName = tidyName(String(mla.name).replace(/^(?:Dr\.?|Doctor|Adv\.?|Capt\.?)\s*/i, '').trim());
        const rev = reversedName(cleanName);

        out.push({
            id: `mla-${row.ac_number || 'x'}-${ac}`,
            name: cleanName,
            shortName: cleanName,
            aliases: rev ? [rev] : [],
            role: 'MLA',
            constituency: String(row.constituency || '').replace(/\s*\((?:SC|ST)\)\s*/i, '').trim(),
            district: row.district || '',
            ac_number: row.ac_number || null,
            party,
            side: sideForParty(party, mla.alliance),
            derived: true,
            handles: registryHandles((HANDLE_REGISTRY.people || {})[`ac:${ac}`]),
        });
    }

    return out;
};

const DERIVED_MLAS = buildDerivedMlas();

// ─────────────────────────────────────────────────────────
// TAGGED COLLECTIONS
// `side` per person comes from their party: JSP 'ours', TDP/BJP 'ally'.
// ─────────────────────────────────────────────────────────

const bySide = (list) => list.map((l) => ({ ...l, side: l.side || sideForParty(l.party) }));

const CABINET_MINISTERS = tagLeaders(bySide(_CABINET_RAW));
const PRESIDING_OFFICERS = tagLeaders(bySide(_PRESIDING_OFFICERS_RAW));
const PARTY_ORG_LEADERS = tagLeaders(bySide(_PARTY_ORG_RAW));
const NATIONAL_ALLY_LEADERS = tagLeaders(bySide(_NATIONAL_ALLY_RAW));
const NATIONAL_OPPOSITION_LEADERS = tagLeaders(_NATIONAL_OPPOSITION_RAW, 'INC', 'opposition');

const ALLY_MLAS = tagLeaders(DERIVED_MLAS.filter((m) => m.side !== 'opposition'));
const OPPOSITION_MLAS = tagLeaders(DERIVED_MLAS.filter((m) => m.side === 'opposition'), 'IND', 'opposition');

const MPS = tagLeaders(bySide(_MPS_RAW));
const ALLY_MPS = MPS.filter((m) => m.side !== 'opposition');
const OPPOSITION_MPS = MPS.filter((m) => m.side === 'opposition');

const byParty = (code) => (l) => normalizeParty(l.party) === code;
const OPPOSITION_CURATED = tagLeaders(_OPPOSITION_RAW, 'YSRCP', 'opposition');

/** The client's own people — Jana Sena only. */
const JSP_LEADERS = [...CABINET_MINISTERS, ...PRESIDING_OFFICERS, ...PARTY_ORG_LEADERS, ...ALLY_MLAS, ...ALLY_MPS]
    .filter((l) => l.side === 'ours');
const YSRCP_LEADERS = OPPOSITION_CURATED.filter(byParty('YSRCP'));
const INC_LEADERS = OPPOSITION_CURATED.filter(byParty('INC'));

/** Everyone on our side of the matrix: the client and its coalition partners. */
const OUR_LEADERS = [
    ...CABINET_MINISTERS,
    ...PRESIDING_OFFICERS,
    ...PARTY_ORG_LEADERS,
    ...NATIONAL_ALLY_LEADERS,
    ...ALLY_MLAS,
    ...ALLY_MPS,
];

const OPPOSITION_PARTIES = [
    {
        id: 'ysrcp',
        name: 'YSRCP',
        full_name: 'YSR Congress Party',
        aliases: ['YSRCP', 'YSRC', 'YCP', 'YSR Congress', 'YSR Congress Party', 'Yuvajana Sramika Rythu Congress Party', 'Fan party', 'వైఎస్సార్సీపీ', 'వైసీపీ'],
        alliance: 'None',
        handles: ['@YSRCParty'],
        leaders: [...YSRCP_LEADERS, ...OPPOSITION_MLAS.filter(byParty('YSRCP')), ...OPPOSITION_MPS.filter(byParty('YSRCP'))],
    },
    {
        id: 'inc',
        name: 'INC',
        full_name: 'Indian National Congress',
        aliases: ['INC', 'Congress', 'AP Congress', 'APCC', 'Andhra Pradesh Congress Committee', 'Indian National Congress', 'Hand party', 'కాంగ్రెస్'],
        alliance: 'INDIA',
        handles: ['@INC_Andhra'],
        leaders: [...INC_LEADERS, ...OPPOSITION_MLAS.filter(byParty('INC')),
            ...NATIONAL_OPPOSITION_LEADERS.filter(byParty('INC'))],
    },
    {
        id: 'cpi',
        name: 'CPI',
        full_name: 'Communist Party of India',
        aliases: ['CPI', 'Communist Party of India'],
        alliance: 'INDIA',
        handles: [],
        leaders: [],
    },
    {
        id: 'cpm',
        name: 'CPI(M)',
        full_name: 'Communist Party of India (Marxist)',
        aliases: ['CPI(M)', 'CPM', 'CPIM', 'Communist Party of India (Marxist)'],
        alliance: 'INDIA',
        handles: [],
        leaders: [],
    },
];

/** Opposition people without a party entity (e.g. PRP) still need a camp. */
const KNOWN_OPP_CODES = new Set(OPPOSITION_PARTIES.map((p) => p.name));
const OTHER_OPPOSITION_LEADERS = [
    ...OPPOSITION_CURATED.filter((l) => !KNOWN_OPP_CODES.has(normalizeParty(l.party))),
    ...OPPOSITION_MLAS.filter((l) => !KNOWN_OPP_CODES.has(normalizeParty(l.party))),
];

const OPPOSITION_LEADERS = [
    ...OPPOSITION_PARTIES.flatMap((p) => p.leaders),
    ...OTHER_OPPOSITION_LEADERS,
];

const ALL_LEADERS = [...OUR_LEADERS, ...OPPOSITION_LEADERS];

// Party accounts from the verified registry (parties without an entry keep theirs).
for (const party of [OUR_PARTY, ...ALLY_PARTIES, ...OPPOSITION_PARTIES]) {
    party.handles = mergeHandles(party.handles || [], registryHandles((HANDLE_REGISTRY.parties || {})[party.id]));
}

module.exports = {
    // Meta
    OUR_PARTY,
    ALLY_PARTIES,
    OPPOSITION_PARTIES,
    // Tagged collections
    CABINET_MINISTERS,
    PRESIDING_OFFICERS,
    PARTY_ORG_LEADERS,
    NATIONAL_ALLY_LEADERS,
    NATIONAL_OPPOSITION_LEADERS,
    ALLY_MLAS,
    OPPOSITION_MLAS,
    ALLY_MPS,
    OPPOSITION_MPS,
    JSP_LEADERS,
    YSRCP_LEADERS,
    INC_LEADERS,
    OUR_LEADERS,
    OPPOSITION_LEADERS,
    ALL_LEADERS,
    // Helpers
    normalizeHandle,
    normalizeParty,
    sideForParty,
    acKey,
    nameKey,
    TRACKED_MLA_PARTIES,
};
