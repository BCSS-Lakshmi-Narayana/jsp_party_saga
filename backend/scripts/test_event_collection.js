/**
 * test_event_collection.js — event collection rules (no database, no API calls).
 *
 *   node scripts/test_event_collection.js
 *
 * Events only collect posts. Checked here: the all-words rules
 * (Event.analysis.match_all) that decide what a scan keeps, and the two JSP
 * event definitions in scripts/create_jsp_events.js.
 */
const { matchAllRules, matchesAllWords } = require('../src/services/eventMonitorService');
const { EVENTS } = require('./create_jsp_events');

let failures = 0;
let passes = 0;
const check = (label, cond, detail) => {
    if (cond) { passes += 1; console.log(`  ok   ${label}`); } else { failures += 1; console.log(`  FAIL ${label}${detail !== undefined ? ` — got ${JSON.stringify(detail)}` : ''}`); }
};
const eq = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), got);

console.log('\nAll-words rules');
const rules = matchAllRules({ analysis: { match_all: ['rukmini scam', ' Dharani  Pawan '] } });
eq('rules parsed to lower-case words', rules, [['rukmini', 'scam'], ['dharani', 'pawan']]);
check('all words, any order, any case', matchesAllWords('SCAM CHESINA KOTA RUKMINI', rules));
check('second rule', matchesAllWords('Dharani Krishna ki @PawanKalyan nyayam cheyali', rules));
check('one word missing → no match', !matchesAllWords('Rukmini garu press meet', rules));
check('Telugu words', matchesAllWords('విశాఖలో కొండలకు గుండు కొడుతూ', matchAllRules({ analysis: { match_all: ['కొండల గుండు'] } })));
eq('no analysis block → no rules', matchAllRules({}), []);
check('no rules → no match', !matchesAllWords('rukmini scam', []));

console.log('\nJSP event definitions');
eq('two events', EVENTS.length, 2);
for (const e of EVENTS) {
    check(`${e.name.slice(0, 30)}…: has keywords`, e.keywords.length > 0);
    check(`${e.name.slice(0, 30)}…: collection only (no analysis settings)`, Object.keys(e.analysis).every((k) => k === 'match_all' || k === 'x_threads'), Object.keys(e.analysis));
    check(`${e.name.slice(0, 30)}…: has a start date (posts before it are skipped)`, e.start_date instanceof Date && !Number.isNaN(e.start_date.getTime()));
    check(`${e.name.slice(0, 30)}…: active, client vertical`, e.status === 'active' && e.data_vertical === null);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
