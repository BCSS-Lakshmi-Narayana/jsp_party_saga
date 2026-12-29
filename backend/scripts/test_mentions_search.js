// Offline test of the Mentions search words: no network, no database.
// Usage: node scripts/test_mentions_search.js
const path = require('path');
const src = path.join(__dirname, '..', 'src');
const out = (s) => process.stdout.write(`${s}\n`);
for (const m of ['log', 'warn', 'error']) console[m] = () => {};

const { __testables: { buildListQuery } } = require(path.join(src, 'controllers/grievanceController'));

let bad = 0;
const ok = (name, cond, detail) => { if (!cond) bad += 1; out(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  -- ${JSON.stringify(detail)}`}`); };

// Evaluate only the text conditions of the query, the way MongoDB would.
const textOf = (cond) => cond['content.text'] && (cond['content.text'].$regex || cond['content.text']);
const finds = async (params, text) => (await buildListQuery(params)).$and
    .filter((g) => g.$or && g.$or.some(textOf))
    .every((g) => g.$or.some((c) => textOf(c) && textOf(c).test(text)));

(async () => {
    const title = 'పవన్,వంగవీటి జోలికొస్తే ఎవడైనా చీరేస్తాం..! | Janasena MLA Bolisetti Srinivas | Pawan | Vangaveeti';
    ok('1. words are found in any order', await finds({ search: 'Bolisetti srinivas MLA' }, title));
    ok('2. every word is needed', !(await finds({ search: 'Bolisetti Ramesh' }, title)));
    ok('3. a search also finds posts that do not name the leadership', await finds({ search: 'Bolisetti' }, 'Tadepalligudem MLA Bolisetti Srinivas visits a school'));
    ok('4. special characters are safe', await finds({ search: '@Bolisetti (MLA' }, 'x') === false);
    const plain = await buildListQuery({});
    ok('5. without a search the leadership filter still applies', JSON.stringify(plain.$and.map((g) => Object.keys(g))).includes('$or') && plain.$and.some((g) => g.$or && g.$or.some((c) => c.tagged_account)));

    out(bad ? `\n${bad} failed` : '\nall passed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
