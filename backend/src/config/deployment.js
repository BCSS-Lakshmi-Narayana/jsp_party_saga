/**
 * Deployment profile — the state-specific facts every LLM prompt and log line
 * needs, in one place. Who is in which camp lives in politicalData.js; this file
 * only phrases it. Re-deploying for another state means editing politicalData.js,
 * the location/data files, and the constants at the top of this file.
 *
 * ⚠ JSP IS A JUNIOR COALITION PARTNER, NOT THE CM's PARTY.
 *   The client is the Jana Sena Party (JSP) and its president Pawan Kalyan,
 *   Deputy Chief Minister of Andhra Pradesh. The government is the TDP-led NDA
 *   coalition (TDP + JSP + BJP) under Chief Minister N. Chandrababu Naidu, so the
 *   client's camp = JSP + its coalition partners; the opposition is YSRCP (and
 *   INC). The leader every brief is about is CLIENT_LEADER (Pawan Kalyan), not
 *   the Chief Minister — builds cloned from CM-client states assumed otherwise.
 */

const { OUR_PARTY, ALLY_PARTIES, OPPOSITION_PARTIES, CABINET_MINISTERS } = require('./politicalData');

const APP_NAME = 'JSP Political Watch';
const STATE_NAME = 'Andhra Pradesh';
const COUNTRY = 'India';
/** The state's name in Telugu script, as local posts write it. */
const STATE_NAME_NATIVE = 'ఆంధ్రప్రదేశ్';

/** How posts in this state are written — fed to prompts that read raw text. */
const LANGUAGES_DESCRIPTION =
    'Telugu (Telugu script, U+0C00–0C7F — not Kannada), very often romanised Telugu/Tenglish ' +
    '(e.g. "prabhutvam", "Senani", "Power Star", "PK garu", "Janasainiku", "Deputy CM garu", "ledu", "kavali"), ' +
    'English from officials and national media, Hindi from national figures, and Urdu in parts of Kurnool, Kadapa and Guntur';

const CHIEF_MINISTER = CABINET_MINISTERS.find((l) => /chief minister/i.test(l.role || '') && !/deputy/i.test(l.role || ''));

/** The leader the client's briefs are about: the JSP president (Deputy CM). */
const CLIENT_LEADER = CABINET_MINISTERS.find((l) => l.id === 'pawan-kalyan')
    || CABINET_MINISTERS.find((l) => /deputy chief minister/i.test(l.role || ''));

/** That leader's office without the notes the roster adds: "Deputy Chief Minister". */
const CLIENT_LEADER_TITLE = String(CLIENT_LEADER?.role || 'Leader').split(/[(;,]/)[0].trim();

const CLIENT_DESCRIPTION =
    `the ${OUR_PARTY.full_name} (${OUR_PARTY.name})` +
    (CLIENT_LEADER ? ` and its president, Deputy Chief Minister ${CLIENT_LEADER.name}` : '') +
    `, a partner in the NDA coalition government of ${STATE_NAME}` +
    (CHIEF_MINISTER ? ` led by Chief Minister ${CHIEF_MINISTER.name} (TDP)` : '');

const partyLabel = (p) => {
    const aka = (p.aliases || []).filter((a) => a !== p.name && a !== p.full_name).slice(0, 2).join('/');
    return `${p.name}${aka ? ` (${aka})` : ''}`;
};

const namedLeaders = (leaders, n) => (leaders || [])
    .filter((l) => !l.derived)
    .map((l) => l.shortName || l.name)
    .slice(0, n);

/** "JSP (Janasena), TDP (Telugu Desam), BJP" — the governing coalition in one line. */
const OUR_CAMP_SUMMARY = [
    partyLabel(OUR_PARTY),
    ...ALLY_PARTIES.map((p) => `${partyLabel(p)} [coalition partner]`),
].join(', ');

/** Leaders of the governing camp most often named in posts — the client's own first. */
const OUR_CAMP_LEADERS = [
    ...namedLeaders(CABINET_MINISTERS.filter((l) => l.party === OUR_PARTY.name), 3),
    ...namedLeaders(CABINET_MINISTERS.filter((l) => l.party !== OUR_PARTY.name), 3),
];

/** "YSRCP (YSR Congress) — Jagan, ...; INC — ..." */
const OPPOSITION_SUMMARY = OPPOSITION_PARTIES
    .map((p) => {
        const leaders = namedLeaders(p.leaders, 3).join(', ');
        return `${partyLabel(p)}${leaders ? ` — ${leaders}` : ''}`;
    })
    .join('; ');

module.exports = {
    APP_NAME,
    STATE_NAME,
    STATE_NAME_NATIVE,
    COUNTRY,
    LANGUAGES_DESCRIPTION,
    CHIEF_MINISTER,
    CLIENT_LEADER,
    CLIENT_LEADER_TITLE,
    CLIENT_DESCRIPTION,
    OUR_CAMP_SUMMARY,
    OUR_CAMP_LEADERS,
    OPPOSITION_SUMMARY,
};
