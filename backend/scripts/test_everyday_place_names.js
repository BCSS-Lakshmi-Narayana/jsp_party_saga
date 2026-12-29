// Offline test: seat names that are also everyday words (Undi, Dhone). Usage: node scripts/test_everyday_place_names.js
const path = require('path');
const src = path.join(__dirname, '..', 'src');
const out = (s) => process.stdout.write(`${s}\n`);
for (const m of ['log', 'warn', 'error']) console[m] = () => {};
const Master = require(path.join(src, 'models/ConstituencyMaster'));
const row = (ac_name, mandal, aliases) => ({ ac_name, ac_key: ac_name.toLowerCase(), mandals: [{ name: mandal, aliases }], villages: [], localities: [], keywords: [`#${mandal.toLowerCase()}`], is_active: true });
const rows = [row('UNDI', 'Undi', ['ఉండి']), row('DHONE', 'Dhone', ['డోన్']), row('KAVALI', 'Kavali', ['కావలి']), row('PITHAPURAM', 'Pithapuram', ['పిఠాపురం'])];
const query = () => { const p = Promise.resolve(rows); for (const k of ['lean', 'select', 'sort']) p[k] = () => p; return p; };
Master.find = query;
try { const S = require(path.join(src, 'models/MlaProfileSettings')); S.find = () => { const p = Promise.resolve([]); for (const k of ['lean', 'select', 'sort']) p[k] = () => p; return p; }; } catch { /* not in this build */ }
const { classifyLocation } = require(path.join(src, 'services/locationClassifierService'));
const { locateDistrict } = require(path.join(src, 'services/districtLocator'));

let bad = 0;
const is = async (text, want) => { const got = (await classifyLocation(text))?.constituency || null; if (got !== want) bad += 1; out(`${got === want ? 'PASS' : 'FAIL'}  ${text} -> ${got}`); };
(async () => {
    await is('Janasena lo undi Jagan ni save chesthunte', null);
    await is('Telugu cinema lagane undi reality ki dooram ga', null);
    await is('పార్టీలో ఉండి ఇలా మాట్లాడటం సరికాదు', null);
    await is('Maaku roads kavali anna', null);
    await is('Kavali MLA visits the hospital', 'KAVALI');
    await is('Great work done by Pawan Kalyan garu', null);
    await is('Undi MLA Raghurama Krishna Raju press meet', 'UNDI');
    await is('ఉండి నియోజకవర్గం లో కొత్త రోడ్లు', 'UNDI');
    await is('ఉండిలో అభివృద్ధి పనులు', 'UNDI');
    await is('Road works in #Undi', 'UNDI');
    await is('Dhone town roads repaired', 'DHONE');
    await is('Pithapuram lo work undi', 'PITHAPURAM');
    for (const t of ['Janasena lo undi party waste', 'పార్టీలో ఉండి ఇలా మాట్లాడటం', 'ఉండిపోయింది', 'Maaku roads kavali', 'work done']) { const d = locateDistrict(t); if (d) bad += 1; out(`${d ? 'FAIL' : 'PASS'}  no district from: ${t}${d ? ` -> ${d.district}` : ''}`); }
    for (const [t, want] of [['ఉండి ఎమ్మెల్యే పర్యటన', 'West Godavari'], ['Kakinada roads', 'Kakinada']]) { const got = locateDistrict(t)?.district || null; if (got !== want) bad += 1; out(`${got === want ? 'PASS' : 'FAIL'}  district from: ${t} -> ${got}`); }
    out(bad ? `\n${bad} failed` : '\nall passed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
