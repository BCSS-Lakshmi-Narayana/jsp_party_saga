/**
 * test_hashtags_schemes.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Covers the two Stage 2 additions — compound-hashtag segmentation and
 * government-scheme entities — with the emphasis on what must NOT change.
 *
 * Both additions are meant to be purely additive: they may turn "no entity
 * found" into "entity found", and nothing else. Most of what follows checks that
 * promise rather than the new capability.
 *
 * Andhra Pradesh / JSP build: expects the roster (config/politicalEntities.js)
 * to provide 'pawan-kalyan', 'jsp', 'tdp', 'n-chandrababu-naidu', 'ysrcp',
 * 'ys-jagan-mohan-reddy', 'state_government' and the scheme-* keys used below.
 *
 *   node scripts/test_hashtags_schemes.js
 */

const { buildPoliticalContext } = require('../src/services/politicalContextService');
const { segmentHashtags, findStanceHashtags, extractHashtags } = require('../src/config/hashtagSignals');
const { POLITICAL_ENTITIES } = require('../src/config/politicalEntities');

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
    if (cond) { pass += 1; console.log(`PASS  ${name}`); }
    else { fail += 1; console.log(`FAIL  ${name}${detail ? `\n        ${detail}` : ''}`); }
};
const keys = (t, opts) => (buildPoliticalContext(t, opts || {}).mentioned_entities || []).map((e) => e.key);
const has = (t, k) => keys(t).includes(k);

console.log('\n── compound hashtags: the gap segmentation exists to close ──');
ok('#AndhraTrustsTDP now resolves TDP', has('#AndhraTrustsTDP', 'tdp'), `got ${keys('#AndhraTrustsTDP')}`);
ok('#PawanKalyan resolves the Deputy CM', has('#PawanKalyan', 'pawan-kalyan'), `got ${keys('#PawanKalyan')}`);
ok('#JanaSenaParty resolves JSP', has('#JanaSenaParty', 'jsp'), `got ${keys('#JanaSenaParty')}`);
ok('segmentation splits case boundaries', segmentHashtags('#AndhraTrustsTDP').includes('TDP'),
    `got "${segmentHashtags('#AndhraTrustsTDP')}"`);
ok('segmentation preserves case (lowercasing would make it a no-op)',
    /[A-Z]/.test(segmentHashtags('#AndhraTrustsTDP')));
ok('nothing to split returns empty', segmentHashtags('#tdp #ysrcp') === '');

console.log('\n── segmentation must NOT invent entities ──');
ok('#AndhraPolitics resolves nothing', keys('#AndhraPolitics').length === 0, `got ${keys('#AndhraPolitics')}`);
ok('#VizagTourism resolves nothing', keys('#VizagTourism').length === 0, `got ${keys('#VizagTourism')}`);
ok('a non-political tag resolves nothing', keys('#GoodMorningFriends').length === 0);
ok('plain text with no hashtags is unaffected',
    keys('The weather in Visakhapatnam is pleasant today').length === 0,
    `got ${keys('The weather in Visakhapatnam is pleasant today')}`);
ok('"including" does not match the INC alias', !has('including everyone', 'inc'));
ok('#IncredibleIndia does not match INC', !has('#IncredibleIndia', 'inc'),
    `got ${keys('#IncredibleIndia')}`);
ok('"tdpatch" does not match TDP', !has('applied the tdpatch today', 'tdp'));

console.log('\n── body text still outranks hashtags ──');
{
    const t = 'Pawan Kalyan inaugurated the project today #AndhraTrustsTDP';
    const ks = keys(t);
    ok('both resolve, body entity first', ks[0] === 'pawan-kalyan' && ks.includes('tdp'), `got ${ks}`);
    const ctx = buildPoliticalContext(t, {});
    ok('primary_target comes from the body, not the hashtag',
        ctx.primary_target === 'pawan-kalyan', `got ${ctx.primary_target}`);
    const bodyOnly = buildPoliticalContext('Pawan Kalyan inaugurated the project today', {});
    ok('adding a hashtag does not change the body-derived primary_target',
        ctx.primary_target === bodyOnly.primary_target);
}

console.log('\n── hashtag stuffing is capped ──');
{
    const stuffed = Array.from({ length: 40 }, (_, i) => `#Tag${i}`).join(' ');
    ok('extraction stops at the cap', extractHashtags(stuffed).length <= 12,
        `got ${extractHashtags(stuffed).length}`);
    ok('duplicates counted once', extractHashtags('#TDP #tdp #Tdp').length === 1);
    // Telugu papers and posts put a zero-width non-joiner after a final virama.
    const te = extractHashtags('#పవన్\u200cకళ్యాణ్ జిందాబాద్');
    ok('a Telugu tag with a ZWNJ is kept whole', te.length === 1 && te[0].length === 12, JSON.stringify(te));
}

console.log('\n── curated stance hashtags ──');
{
    const s = findStanceHashtags('కూటమి ప్రభుత్వంపై విమర్శ #HitlerChandrababu #BabuSuretyMosamGuarantee');
    ok('both attack tags found', s.length === 2 && s.every((x) => x.direction === 'attack'), JSON.stringify(s));
    const sup = findStanceHashtags('ప్రజలకు లబ్ధి #SuperSixSuperHit');
    ok('Super Six campaign tag found as support for the coalition scheme',
        sup.length === 1 && sup[0].direction === 'support' && sup[0].target === 'scheme-super-six', JSON.stringify(sup));
    const pk = findStanceHashtags('#PackageStar');
    ok('#PackageStar is an attack on Pawan Kalyan (the client)', pk.length === 1 && pk[0].direction === 'attack' && pk[0].target === 'pawan-kalyan', JSON.stringify(pk));
    const opp = findStanceHashtags('#PsychoPovaliCycleRaavali');
    ok('#PsychoPovaliCycleRaavali (TDP campaign vs YSRCP) attacks YSRCP, not us', opp.length === 1 && opp[0].target === 'ysrcp', JSON.stringify(opp));
    const zw = findStanceHashtags('#Super\u200cSixSuperHit');
    ok('a stray ZWNJ inside a Latin tag does not defeat the lookup', zw.length === 1, JSON.stringify(zw));
    ok('targets resolve to real roster keys',
        s.every((x) => !!POLITICAL_ENTITIES[x.target]), JSON.stringify(s));
    ok('an uncurated tag yields no direction', findStanceHashtags('#RandomTag').length === 0);
    ok('lookup is case-insensitive', findStanceHashtags('#SUPERSIXSUPERHIT').length === 1);
    const all = require('../src/config/hashtagSignals').STANCE_HASHTAGS;
    const bad = Object.entries(all).filter(([, v]) => !POLITICAL_ENTITIES[v.target]);
    ok('every curated target exists in the roster', bad.length === 0,
        bad.map(([k, v]) => `${k}→${v.target}`).join(', '));
    ok('every curated direction is attack|support',
        Object.values(all).every((v) => ['attack', 'support'].includes(v.direction)));
}

console.log('\n── government schemes ──');
ok('English scheme name resolves', has('Talliki Vandanam money not credited for three months', 'scheme-talliki-vandanam'),
    `got ${keys('Talliki Vandanam money not credited for three months')}`);
ok('free-bus scheme resolves', has('Stree Shakti buses are overcrowded', 'scheme-stree-shakti'),
    `got ${keys('Stree Shakti buses are overcrowded')}`);
ok('Telugu scheme name resolves', has('తల్లికి వందనం డబ్బులు రాలేదు', 'scheme-talliki-vandanam'),
    `got ${keys('తల్లికి వందనం డబ్బులు రాలేదు')}`);
ok('Annadata Sukhibhava resolves', has('Annadata Sukhibhava amount not deposited in Palnadu', 'scheme-annadata-sukhibhava'));
ok("the Deputy CM's Palle Panduga resolves", has('Palle Panduga roads still incomplete in our village', 'scheme-palle-panduga'));
ok('scheme post is no longer "irrelevant"',
    buildPoliticalContext('NTR Bharosa pension stuck for months', {}).mode !== 'irrelevant');

console.log('\n── a scheme must never outrank a named leader ──');
{
    const ctx = buildPoliticalContext('Pawan Kalyan defended the Talliki Vandanam scheme today', {});
    ok('primary_target is the person, not the scheme',
        ctx.primary_target === 'pawan-kalyan', `got ${ctx.primary_target}`);
    const sch = POLITICAL_ENTITIES['scheme-talliki-vandanam'];
    const pk = POLITICAL_ENTITIES['pawan-kalyan'];
    ok('scheme priority sits below every person/party', !!sch && !!pk && sch.priority < pk.priority);
    ok('schemes are aligned to us', !!sch && sch.alignment === 'ally');
    ok('schemes are typed distinctly', !!sch && sch.type === 'scheme');
}

console.log('\n── no alias collisions introduced ──');
{
    const schemeKeys = Object.keys(POLITICAL_ENTITIES).filter((k) => POLITICAL_ENTITIES[k].type === 'scheme');
    ok(`${schemeKeys.length} scheme entities registered`, schemeKeys.length >= 8);
    const nonScheme = Object.entries(POLITICAL_ENTITIES).filter(([, e]) => e.type !== 'scheme');
    const clashes = [];
    for (const k of schemeKeys) {
        for (const a of POLITICAL_ENTITIES[k].aliases) {
            for (const [ok2, e] of nonScheme) {
                if ((e.aliases || []).some((x) => String(x).toLowerCase() === a)) clashes.push(`${a}: ${k} vs ${ok2}`);
            }
        }
    }
    ok('no scheme alias collides with a person or party', clashes.length === 0, clashes.join(' | '));
    ok('no scheme alias is dangerously short',
        schemeKeys.every((k) => POLITICAL_ENTITIES[k].aliases.every((a) => a.length >= 4)));
}

console.log(`\n================  ${pass} passed, ${fail} failed  ================\n`);
process.exit(fail ? 1 : 0);
