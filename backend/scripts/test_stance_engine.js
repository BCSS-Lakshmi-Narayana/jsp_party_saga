#!/usr/bin/env node
/**
 * Deterministic regression suite for the Stage 4 stance engine.
 *
 * No LLM, no DB, no network — runs in milliseconds and exits non-zero on any
 * failure, so "did I break the cases that already worked?" is a one-second
 * question instead of a judgement call.
 *
 *   node scripts/test_stance_engine.js
 *
 * RUN THIS after ANY change to:
 *   src/services/stanceEngine.js
 *   src/services/entityResolver.js
 *   src/config/politicalData.js
 *   src/config/politicalEntities.js
 *
 * Sections:
 *   A — regression: single-side actor logic (pins pre-existing behaviour)
 *   B — attack_target field shape (incl. the praise-of-ally asymmetry)
 *   C — multi-entity posts resolved via sentiment_target
 *   D — author-is-target correction, with safety cases
 *   E — cross-camp prior, with safety cases
 *   F — Andhra Pradesh roster wiring: alignment inferred from the roster, not passed in
 */

const { compute } = require('../src/services/stanceEngine');
const { POLITICAL_ENTITIES, PRIMARY_TARGET_KEY } = require('../src/config/politicalEntities');

/* ─── helpers ───────────────────────────────────────────────────────── */

const ally = (n = 'Pawan Kalyan') => ({ text: n, canonical: n, affiliation: 'ally', confidence: 0.9 });
const opp = (n = 'Y. S. Jagan Mohan Reddy') => ({ text: n, canonical: n, affiliation: 'opposition', confidence: 0.9 });
const neut = (n = 'Andhra Pradesh Police') => ({ text: n, canonical: n, affiliation: 'neutral', confidence: 0.9 });

const E = (canonical, alignment) => ({ canonical, alignment });
const ctxWith = (ents = [], mode = 'about_target') => ({ mode, mentioned_entities: ents });
const ctxAuthor = (align, ents = [], mode = 'about_target') => ({
    mode,
    mentioned_entities: ents,
    author_alignment: align,
});

let pass = 0;
let fail = 0;

const t = (name, got, expStance, expBen) => {
    const ok = got.stance === expStance && got.beneficiary === expBen;
    if (ok) pass += 1; else fail += 1;
    console.log(`${ok ? 'PASS' : '*** FAIL'}  ${name}`);
    if (!ok) {
        console.log(`        got ${got.stance}/${got.beneficiary}  exp ${expStance}/${expBen}  [${got.rationale}]`);
    }
};

const tField = (name, actual, expected) => {
    const ok = actual === expected;
    if (ok) pass += 1; else fail += 1;
    console.log(`${ok ? 'PASS' : '*** FAIL'}  ${name}${ok ? '' : `  (got "${actual}", exp "${expected}")`}`);
};

/* ═══ A. REGRESSION — actor-only logic, no sentiment_target ═══════════ */
console.log('\n=== A. REGRESSION: no sentiment_target → actor-only truth table ===');

t('ally attacked → anti_target',
    compute({ resolvedActors: [ally()], generic_sentiment: 'negative', ctx: ctxWith() }),
    'anti_target', 'opposition');

t('ally praised → pro_target',
    compute({ resolvedActors: [ally()], generic_sentiment: 'positive', ctx: ctxWith() }),
    'pro_target', 'ours');

t('ally, neutral tone → neutral',
    compute({ resolvedActors: [ally()], generic_sentiment: 'neutral', ctx: ctxWith() }),
    'neutral', 'none');

t('opposition attacked → pro_target_indirect',
    compute({ resolvedActors: [opp()], generic_sentiment: 'negative', ctx: ctxWith() }),
    'pro_target_indirect', 'ours');

t('opposition praised → anti_target_indirect',
    compute({ resolvedActors: [opp()], generic_sentiment: 'positive', ctx: ctxWith() }),
    'anti_target_indirect', 'opposition');

t('opposition, neutral tone → neutral',
    compute({ resolvedActors: [opp()], generic_sentiment: 'neutral', ctx: ctxWith() }),
    'neutral', 'none');

t('actor order honoured when no target (ally first)',
    compute({ resolvedActors: [ally(), opp()], generic_sentiment: 'negative', ctx: ctxWith() }),
    'anti_target', 'opposition');

t('ctx fallback: neutral actors, ally in mentioned_entities',
    compute({
        resolvedActors: [neut()],
        generic_sentiment: 'negative',
        ctx: ctxWith([E('Pawan Kalyan', 'ally')]),
    }),
    'anti_target', 'opposition');

t('ctx fallback: neutral actors, opposition in mentioned_entities',
    compute({
        resolvedActors: [neut()],
        generic_sentiment: 'negative',
        ctx: ctxWith([E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'pro_target_indirect', 'ours');

// JSP rule: an unnamed complaint is the TDP-led government's, not the client's.
t('civic grievance, nobody named, negative → neutral (coalition govt, not JSP)',
    compute({ resolvedActors: [], candidateSubjects: [{ text: 'farmers' }], generic_sentiment: 'negative', ctx: ctxWith([], 'civic_grievance') }),
    'neutral', 'none');

t('civic improvement, nobody named, positive → neutral (coalition govt, not JSP)',
    compute({ resolvedActors: [], candidateSubjects: [{ text: 'farmers' }], generic_sentiment: 'positive', ctx: ctxWith([], 'civic_grievance') }),
    'neutral', 'none');

t('NO TONE MIRRORING: general_politics, nothing resolvable, negative → neutral',
    compute({ resolvedActors: [neut()], generic_sentiment: 'negative', ctx: ctxWith([], 'general_politics') }),
    'neutral', 'none');

t('NO TONE MIRRORING: general_politics, nothing resolvable, positive → neutral',
    compute({ resolvedActors: [neut()], generic_sentiment: 'positive', ctx: ctxWith([], 'general_politics') }),
    'neutral', 'none');

t('mode=irrelevant, nothing resolves to a side → unrelated',
    compute({ resolvedActors: [neut()], generic_sentiment: 'negative', ctx: ctxWith([], 'irrelevant') }),
    'unrelated', 'none');

// Stage 2 had no alias for the name (e.g. a Devanagari spelling), but the
// resolver matched it on the translation: the resolved side wins.
t('mode=irrelevant but resolver found an ally → scored, not discarded',
    compute({ resolvedActors: [ally()], generic_sentiment: 'negative', ctx: ctxWith([], 'irrelevant') }),
    'anti_target', 'opposition');

// Raw-sentiment fallback: the model gave no clear tone toward the target.
t('ally named, target tone neutral, raw positive → pro_target',
    compute({ resolvedActors: [ally()], generic_sentiment: 'neutral', raw_sentiment: 'positive', ctx: ctxWith() }),
    'pro_target', 'ours');

t('civic grievance about a JSP department, target tone neutral, raw negative → anti_target',
    compute({ resolvedActors: [], candidateSubjects: ['residents'], generic_sentiment: 'neutral', raw_sentiment: 'negative',
        ctx: { ...ctxWith([], 'civic_grievance'), client_department: { minister: 'Pawan Kalyan', department: 'Panchayat Raj' } } }),
    'anti_target', 'opposition');

// A clear target tone always wins over the raw mood (mixed posts).
t('explicit negative target tone beats positive raw mood',
    compute({ resolvedActors: [ally()], generic_sentiment: 'negative', raw_sentiment: 'positive', ctx: ctxWith() }),
    'anti_target', 'opposition');

t('civic grievance naming nobody, negative → neutral',
    compute({ resolvedActors: [], candidateSubjects: [], generic_sentiment: 'negative', ctx: ctxWith([], 'civic_grievance') }),
    'neutral', 'none');

t('ration-mafia complaint naming nobody → anti_target on Nadendla Manohar (Civil Supplies)',
    compute({ resolvedActors: [], candidateSubjects: [], generic_sentiment: 'negative',
        ctx: { ...ctxWith([], 'civic_grievance'), client_department: { minister: 'Nadendla Manohar', department: 'Food & Civil Supplies' } } }),
    'anti_target', 'opposition');

t('completely empty input → unrelated',
    compute({ resolvedActors: [], candidateSubjects: [], generic_sentiment: 'negative', ctx: ctxWith() }),
    'unrelated', 'none');

/* ═══ B. attack_target field shape ═══════════════════════════════════ */
console.log('\n=== B. attack_target field preserved exactly ===');

tField('praise-of-ally leaves attack_target EMPTY (deliberate asymmetry)',
    compute({ resolvedActors: [ally()], generic_sentiment: 'positive', ctx: ctxWith() }).attack_target,
    '');

tField('attack-on-ally names the ally',
    compute({ resolvedActors: [ally()], generic_sentiment: 'negative', ctx: ctxWith() }).attack_target,
    'Pawan Kalyan');

tField('attack-on-opposition names the opposition',
    compute({ resolvedActors: [opp()], generic_sentiment: 'negative', ctx: ctxWith() }).attack_target,
    'Y. S. Jagan Mohan Reddy');

tField('praise-of-opposition leaves attack_target EMPTY (praise is not an attack)',
    compute({ resolvedActors: [opp()], generic_sentiment: 'positive', ctx: ctxWith() }).attack_target,
    '');

/* ═══ C. multi-entity posts — sentiment_target breaks the tie ════════ */
console.log('\n=== C. NEW: multi-entity posts resolved via sentiment_target ===');

t('THE FAILING SHAPE: opposition speaker, our government is the target, negative → anti_target',
    compute({
        resolvedActors: [opp('YSRCP'), ally('Pawan Kalyan'), neut()],
        resolvedTarget: ally('Pawan Kalyan'),
        generic_sentiment: 'negative',
        ctx: ctxWith([E('YSRCP', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'anti_target', 'opposition');

t('opposition figure praising our CM (both named) → pro_target',
    compute({
        resolvedActors: [opp(), ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'positive',
        ctx: ctxWith([E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'pro_target', 'ours');

t('MUST NOT REGRESS: attack on opposition with a passing ally mention → pro_target_indirect',
    compute({
        resolvedActors: [ally(), opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'negative',
        ctx: ctxWith([E('Pawan Kalyan', 'ally'), E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'pro_target_indirect', 'ours');

t('neutral-aligned target falls back to actor logic',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: neut(),
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'pro_target_indirect', 'ours');

t('unresolvable target (affiliation null) falls back to actor logic',
    compute({
        resolvedActors: [ally()],
        resolvedTarget: { text: 'farmers', canonical: null, affiliation: null },
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'anti_target', 'opposition');

t('target resolves with NO actors at all → still scored',
    compute({
        resolvedActors: [],
        resolvedTarget: ally(),
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'anti_target', 'opposition');

t('target=opposition, neutral tone → neutral',
    compute({
        resolvedActors: [ally(), opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'neutral',
        ctx: ctxWith(),
    }),
    'neutral', 'none');

/* ═══ D. author-is-target correction ═════════════════════════════════ */
console.log('\n=== D. author-is-target correction (speaker mistaken for target) ===');

t('opposition author, target mis-extracted as itself, ally present → re-pointed to anti_target',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'anti_target', 'opposition');

t('ally author, target mis-extracted as itself, opposition present → re-pointed to pro_target_indirect',
    compute({
        resolvedActors: [ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor('ally', [E('Pawan Kalyan', 'ally'), E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'pro_target_indirect', 'ours');

t('SAFETY: opposition author attacking another opposition party, NO ally present → untouched',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'pro_target_indirect', 'ours');

t('own party as target, negative, no other camp named → neutral (speaker attacks an unplaced party, e.g. the EC)',
    compute({
        resolvedActors: [{ text: 'YSRCP', key: 'ysrcp', canonical: 'YSR Congress Party', affiliation: 'opposition', confidence: 0.9 }],
        resolvedTarget: { text: 'YSRCP', key: 'ysrcp', canonical: 'YSR Congress Party', affiliation: 'opposition', confidence: 0.9 },
        generic_sentiment: 'negative',
        ctx: { ...ctxAuthor('opposition', [E('YSR Congress Party', 'opposition')]), author_party: 'ysrcp' },
    }),
    'neutral', 'none');

t('own party as the only actor (target unplaced), negative → neutral',
    compute({
        resolvedActors: [{ text: 'YSRCP', key: 'ysrcp', canonical: 'YSR Congress Party', affiliation: 'opposition', confidence: 0.9 }],
        resolvedTarget: { text: 'Chief Election Commissioner', key: null, canonical: null, affiliation: null, confidence: 0.25 },
        generic_sentiment: 'negative',
        ctx: { ...ctxAuthor('opposition', [E('YSR Congress Party', 'opposition')]), author_party: 'ysrcp' },
    }),
    'neutral', 'none');

t('citizen attacking YSRCP (no author party) is still pro client',
    compute({
        resolvedActors: [{ text: 'YSRCP', key: 'ysrcp', canonical: 'YSR Congress Party', affiliation: 'opposition', confidence: 0.9 }],
        generic_sentiment: 'negative',
        ctx: ctxAuthor(null, [E('YSR Congress Party', 'opposition')]),
    }),
    'pro_target_indirect', 'ours');

t('SAFETY: target already correct (cross-camp) → correction does not fire',
    compute({
        resolvedActors: [opp(), ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'anti_target', 'opposition');

t('SAFETY: positive tone is never re-pointed',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    // cross-camp prior does NOT apply (author and target are the same camp),
    // so this stays a plain praise-of-opposition.
    'anti_target_indirect', 'opposition');

t('SAFETY: unknown author (null alignment) → correction never fires',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor(null, [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'pro_target_indirect', 'ours');

/* ═══ E. cross-camp prior ════════════════════════════════════════════ */
console.log('\n=== E. cross-camp prior (an opponent addressing our side is not endorsing it) ===');

t('opposition author + ally target + mislabelled positive → downgraded to neutral + review',
    compute({
        resolvedActors: [opp(), ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'neutral', 'none');

t('ally author + opposition target + positive → downgraded to neutral (symmetric)',
    compute({
        resolvedActors: [ally(), opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor('ally', [E('Pawan Kalyan', 'ally'), E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'neutral', 'none');

t('SAFETY: ally author praising ally → genuine praise NOT downgraded',
    compute({
        resolvedActors: [ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor('ally', [E('Pawan Kalyan', 'ally')]),
    }),
    'pro_target', 'ours');

t('SAFETY: opposition author praising own side → NOT downgraded',
    compute({
        resolvedActors: [opp()],
        resolvedTarget: opp(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition')]),
    }),
    'anti_target_indirect', 'opposition');

t('SAFETY: unknown author + positive about ally → stays pro_target',
    compute({
        resolvedActors: [ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'positive',
        ctx: ctxAuthor(null, [E('Pawan Kalyan', 'ally')]),
    }),
    'pro_target', 'ours');

t('SAFETY: cross-camp prior does not fire on negative tone (author correction owns that)',
    compute({
        resolvedActors: [opp(), ally()],
        resolvedTarget: ally(),
        generic_sentiment: 'negative',
        ctx: ctxAuthor('opposition', [E('Y. S. Jagan Mohan Reddy', 'opposition'), E('Pawan Kalyan', 'ally')]),
    }),
    'anti_target', 'opposition');

/* ═══ F. Andhra Pradesh roster wiring ═══════════════════════════════ */
console.log('\n=== F. Andhra Pradesh roster wiring: alignment inferred from the roster ===');

{
    const { ALLY_PARTIES, OUR_PARTY } = require('../src/config/politicalData');
    const PE = require('../src/config/politicalEntities');
    const pk = POLITICAL_ENTITIES[PRIMARY_TARGET_KEY];
    const al = (k) => POLITICAL_ENTITIES[k] && POLITICAL_ENTITIES[k].alignment;
    tField('primary target resolves to Pawan Kalyan', pk && pk.canonical, 'Pawan Kalyan');
    tField('primary target is ALLY-aligned', pk && pk.alignment, 'ally');
    tField('client party is JSP', OUR_PARTY.id, 'jsp');
    tField('client is in power (coalition partner)', OUR_PARTY.in_power, true);
    tField('JSP is ALLY (client party)', al('jsp'), 'ally');
    tField('coalition partners are TDP and BJP', ALLY_PARTIES.map((p) => p.id).sort().join(','), 'bjp,tdp');
    tField('TDP is ALLY (coalition partner)', al('tdp'), 'ally');
    tField('BJP is ALLY (coalition partner)', al('bjp'), 'ally');
    tField('YSRCP is OPPOSITION', al('ysrcp'), 'opposition');
    tField('Congress is OPPOSITION', al('inc'), 'opposition');
    tField('state government is ALLY (client in government)', al('state_government'), 'ally');
    tField('Union government is ALLY (NDA)', al('union_government'), 'ally');
    tField('CM Chandrababu Naidu is ALLY', al('n-chandrababu-naidu'), 'ally');
    tField('Nara Lokesh is ALLY', al('nara-lokesh'), 'ally');
    tField('Y. S. Jagan Mohan Reddy is OPPOSITION', al('ys-jagan-mohan-reddy'), 'opposition');
    tField('APCC president Y. S. Sharmila is OPPOSITION', al('ys-sharmila'), 'opposition');
    tField('Nadendla Manohar is ALLY', al('nadendla-manohar'), 'ally');
    tField('Nadendla Manohar is the secondary target', POLITICAL_ENTITIES[PE.SECONDARY_TARGET_KEY].canonical, 'Nadendla Manohar');
    tField('PM Modi is ALLY here', al('narendra-modi'), 'ally');
    tField('Rahul Gandhi is OPPOSITION', al('rahul-gandhi'), 'opposition');
    tField('Talliki Vandanam scheme is ALLY', al('scheme-talliki-vandanam'), 'ally');
    tField('Palle Panduga scheme is ALLY', al('scheme-palle-panduga'), 'ally');
    tField('Governor is NEUTRAL', al('ap_governor'), 'neutral');
    tField('TTD is NEUTRAL', al('ap_ttd'), 'neutral');
    const m = (txt) => PE.findAliasMatches(txt).map((x) => x.entityKeys[0]);
    const all = (txt) => PE.findAliasMatches(txt).flatMap((x) => x.entityKeys);
    tField('Telugu: పవన్ కళ్యాణ్ → Pawan Kalyan', m('డిప్యూటీ సీఎం పవన్ కళ్యాణ్ పర్యటన')[0], 'pawan-kalyan');
    tField('Telugu suffix: పవన్ కళ్యాణ్‌కు → Pawan Kalyan', m('పవన్ కళ్యాణ్‌కు స్వాగతం')[0], 'pawan-kalyan');
    tField('Telugu: జనసేనాని → Pawan Kalyan', m('జనసేనాని ప్రసంగం')[0], 'pawan-kalyan');
    tField('Telugu: చంద్రబాబు → CM', m('సీఎం చంద్రబాబు సమీక్ష')[0], 'n-chandrababu-naidu');
    tField('Telugu: జగన్ → Jagan', m('మాజీ సీఎం జగన్ విమర్శలు')[0], 'ys-jagan-mohan-reddy');
    tField('Telugu: తల్లికి వందనం → scheme', m('తల్లికి వందనం డబ్బులు')[0], 'scheme-talliki-vandanam');
    tField('Telugu: జనసేన → JSP', m('జనసేన పార్టీ సమావేశం').includes('jsp'), true);
    tField('"YSR Congress" is YSRCP, not INC', all('YSR Congress leaders protest').includes('inc'), false);
    tField('"YSR Congress" resolves to YSRCP', all('YSR Congress leaders protest').includes('ysrcp'), true);
    tField('Telugu "వైఎస్సార్ కాంగ్రెస్" is not INC', all('వైఎస్సార్ కాంగ్రెస్ నేతలు').includes('inc'), false);
    tField('"incident" does not match INC', m('police incident report').includes('inc'), false);
    tField('bare "pawan" is not Pawan Kalyan', m('pawan singh song').includes('pawan-kalyan'), false);
}

t('actor carrying only a roster KEY (no affiliation) still resolves to ally',
    compute({
        resolvedActors: [{ text: 'PK', key: PRIMARY_TARGET_KEY, canonical: 'Pawan Kalyan', affiliation: null }],
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'anti_target', 'opposition');

t('target carrying only a roster KEY (no affiliation) still resolves to opposition',
    compute({
        resolvedActors: [],
        resolvedTarget: { text: 'YSRCP', key: 'ysrcp', canonical: 'YSR Congress Party', affiliation: null },
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'pro_target_indirect', 'ours');

t('legacy stored key "bsk" still resolves to the primary target',
    compute({
        resolvedActors: [{ text: 'bsk', key: 'bsk', canonical: null, affiliation: null }],
        generic_sentiment: 'negative',
        ctx: ctxWith(),
    }),
    'anti_target', 'opposition');

/* ═══ G. JSP rule: only Pawan Kalyan / JSP can be hurt ══════════════════ */
console.log('\n=== G. JSP rule: coalition partners (TDP, BJP, govt) score neutral ===');
const cbn = { text: 'Chandrababu', key: 'n-chandrababu-naidu', canonical: 'N. Chandrababu Naidu', affiliation: 'ally' };
const tdp = { text: 'TDP', key: 'tdp', canonical: POLITICAL_ENTITIES.tdp.canonical, affiliation: 'ally' };
const pk = { text: 'Pawan', key: 'pawan-kalyan', canonical: 'Pawan Kalyan', affiliation: 'ally' };

t('attack on CBN → neutral', compute({ resolvedActors: [cbn], resolvedTarget: cbn, generic_sentiment: 'negative', ctx: ctxWith() }), 'neutral', 'none');
t('praise of CBN → neutral', compute({ resolvedActors: [cbn], resolvedTarget: cbn, generic_sentiment: 'positive', ctx: ctxWith() }), 'neutral', 'none');
t('attack on TDP via actor fallback → neutral', compute({ resolvedActors: [tdp], generic_sentiment: 'negative', ctx: ctxWith() }), 'neutral', 'none');
t('attack on the state government → neutral',
    compute({ resolvedActors: [], resolvedTarget: { key: 'state_government', canonical: POLITICAL_ENTITIES.state_government.canonical, affiliation: 'ally' }, generic_sentiment: 'negative', ctx: ctxWith() }),
    'neutral', 'none');
t('TDP-run scheme complaint (context rule) → neutral',
    compute({ generic_sentiment: 'negative', ctx: ctxWith([{ key: 'scheme-talliki-vandanam', canonical: POLITICAL_ENTITIES['scheme-talliki-vandanam'].canonical, alignment: 'ally' }], 'about_target') }),
    'neutral', 'none');
t('JSP-run scheme complaint (Palle Panduga) → anti_target',
    compute({ generic_sentiment: 'negative', ctx: ctxWith([{ key: 'scheme-palle-panduga', canonical: POLITICAL_ENTITIES['scheme-palle-panduga'].canonical, alignment: 'ally' }], 'about_target') }),
    'anti_target', 'opposition');
t('attack on Pawan Kalyan → anti_target', compute({ resolvedActors: [pk], resolvedTarget: pk, generic_sentiment: 'negative', ctx: ctxWith() }), 'anti_target', 'opposition');
t('CBN and Pawan both named, no target, negative → the JSP actor is scored',
    compute({ resolvedActors: [cbn, pk], generic_sentiment: 'negative', ctx: ctxWith() }), 'anti_target', 'opposition');
t('attack on YSRCP is still pro_target_indirect',
    compute({ resolvedActors: [opp()], resolvedTarget: opp(), generic_sentiment: 'negative', ctx: ctxWith() }), 'pro_target_indirect', 'ours');

/* ─── report ────────────────────────────────────────────────────────── */
console.log(`\n================  ${pass} passed, ${fail} failed  ================\n`);
process.exit(fail ? 1 : 0);
