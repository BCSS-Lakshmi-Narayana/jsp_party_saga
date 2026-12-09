#!/usr/bin/env node
/**
 * Builds the three map layers in frontend/public:
 *   state_ac.geojson        175 assembly constituencies (2008 delimitation, AP numbering 1-175)
 *   state_districts.geojson 28 districts (the 1 Jan 2026 frame: Markapuram and Polavaram included)
 *   state_outline.geojson   state outline
 *
 * Source: HindustanTimesLabs/shapefiles andhrapradesh_AC.json (MIT). It is the
 * residual (post-2014) Andhra Pradesh only: 177 features, AC_NO 120-294 in
 * the united-AP numbering (Telangana held 1-119), plus two unnamed AC_NO 0
 * slivers (9.6 km² in Krishna, 20 km² in Nellore; dropped, as Karnataka's AC 0).
 * AP renumbered its seats after the 2014 bifurcation, so AP number = AC_NO - 119
 * (Ichchapuram 120 -> 1, Kuppam 294 -> 175). The file's DIST_NAME is the
 * 13-district frame and is not used: every AC takes its current district from
 * AC_DISTRICT below, and its spelling, Lok Sabha seat and reservation from
 * backend/src/data/state_voter_profiles.json when that file holds the 175
 * AP seats, else from the cleaned source attributes. The older
 * andhrapradesh-pre2014_AC.json in the same repository is united AP (294 seats,
 * Telangana included) and must not be used.
 *
 * Districts are the ACs dissolved by current district, so AC and district
 * edges always nest. AP drew its 2022 districts mostly along AC lines; the
 * seats below straddle a district line and are drawn wholly in the district
 * named here (by the AC's main town / the district that lists it), so those
 * edges are approximate:
 *   31 Pendurthi (Anakapalli; Pendurthi mandal is Visakhapatnam)
 *   42 Ramachandrapuram (Konaseema; Kajuluru mandal is Kakinada)
 *   120 Gudur (Nellore since 2026: Gudur, Chillakur, Kota; Vakadu and Chittamur stay in Tirupati)
 *   122 Venkatagiri (Tirupati; Rapur, Kaluvoya, Sydapuram mandals are Nellore)
 *   138 Panyam (Kurnool; Panyam and Gadivemula mandals are Nandyal)
 *   155 Raptadu (Anantapur; Kanaganapalle, Ramagiri, C.K. Palle are Sri Sathya Sai)
 *   165 Punganur (Annamayya since 2026; Pulicherla and Rompicherla stay in Chittoor)
 *   170 Nagari (Chittoor; Puttur and Vadamalapeta are Tirupati)
 * 2026 moves applied: 53 Rampachodavaram -> Polavaram; 102, 111, 112, 113 ->
 * Markapuram; 105 Addanki Bapatla -> Prakasam; 109 Kandukur Nellore -> Prakasam;
 * 48 Mandapeta Konaseema -> East Godavari; 125 Rajampet Annamayya -> Kadapa;
 * 127 Kodur Annamayya -> Tirupati; 120 Gudur Tirupati -> Nellore; 165 Punganur
 * Chittoor -> Annamayya.
 *
 * Requires network access, d3-geo, and mapshaper (npx, or MAPSHAPER_BIN):
 *   node frontend/scripts/build_state_geojson.js
 * AC_SRC_FILE=<path to andhrapradesh_AC.json> skips the download.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');
const { geoArea } = require('d3-geo');

const STATE = 'Andhra Pradesh';
const N_AC = 175;
const AC_OFFSET = 119; // united-AP AC_NO minus this = AP AC number
const SRC_URL = 'https://raw.githubusercontent.com/HindustanTimesLabs/shapefiles/master/state_ut/andhrapradesh/assembly/andhrapradesh_AC.json';
const PUBLIC = path.join(__dirname, '..', 'public');
const PROFILES = (() => {
  try {
    const p = require('../../backend/src/data/state_voter_profiles.json');
    return Array.isArray(p) && p.length === N_AC ? p : [];
  } catch { return []; }
})();

/** Current district of each AC (28 districts; names as in backend/src/data/state_geo.json). */
const RANGES = [
  [1, 8, 'Srikakulam'], [9, 9, 'Vizianagaram'], [10, 13, 'Parvathipuram Manyam'], [14, 19, 'Vizianagaram'],
  [20, 25, 'Visakhapatnam'], [26, 27, 'Anakapalli'], [28, 29, 'Alluri Sitharama Raju'], [30, 34, 'Anakapalli'],
  [35, 39, 'Kakinada'], [40, 40, 'East Godavari'], [41, 41, 'Kakinada'], [42, 47, 'Konaseema'],
  [48, 51, 'East Godavari'], [52, 52, 'Kakinada'], [53, 53, 'Polavaram'], [54, 55, 'East Godavari'],
  [56, 62, 'West Godavari'], [63, 65, 'Eluru'], [66, 66, 'East Godavari'], [67, 68, 'Eluru'], [69, 69, 'NTR'],
  [70, 70, 'Eluru'], [71, 72, 'Krishna'], [73, 73, 'Eluru'], [74, 78, 'Krishna'], [79, 84, 'NTR'],
  [85, 85, 'Palnadu'], [86, 88, 'Guntur'], [89, 90, 'Bapatla'], [91, 91, 'Guntur'], [92, 92, 'Bapatla'],
  [93, 95, 'Guntur'], [96, 101, 'Palnadu'], [102, 102, 'Markapuram'], [103, 103, 'Prakasam'], [104, 104, 'Bapatla'],
  [105, 105, 'Prakasam'], [106, 106, 'Bapatla'], [107, 110, 'Prakasam'], [111, 113, 'Markapuram'],
  [114, 120, 'Nellore'], [121, 122, 'Tirupati'], [123, 123, 'Nellore'], [124, 126, 'Kadapa'], [127, 127, 'Tirupati'],
  [128, 128, 'Annamayya'], [129, 133, 'Kadapa'], [134, 136, 'Nandyal'], [137, 138, 'Kurnool'], [139, 141, 'Nandyal'],
  [142, 147, 'Kurnool'], [148, 155, 'Anantapur'], [156, 161, 'Sri Sathya Sai'], [162, 165, 'Annamayya'],
  [166, 169, 'Tirupati'], [170, 175, 'Chittoor'],
];
const AC_DISTRICT = {};
for (const [a, b, d] of RANGES) for (let n = a; n <= b; n++) AC_DISTRICT[n] = d;

/** Source spellings that differ from the ECI roll (AP numbering). */
const AC_NAME_FIX = { 53: 'Rampachodavaram' };
/** Lok Sabha seat names as the ECI writes them (the source has older spellings). */
const PC_NAME_FIX = { Anakapalle: 'Anakapalli' };
/** Reservations the source name omits (AP has 29 SC + 7 ST seats). */
const RESERVED_FIX = { 53: 'ST' };

const download = (url) => new Promise((resolve, reject) => {
  https.get(url, (res) => {
    if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve(body));
  }).on('error', reject);
});

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-.(])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const RESERVED_RX = /\s*\((SC|ST)\)?\s*$/i;
const splitReserved = (s) => {
  const m = String(s || '').trim().match(RESERVED_RX);
  return { name: String(s || '').replace(RESERVED_RX, '').trim(), reserved: m ? m[1].toUpperCase() : null };
};

const toMultiPolygon = (geom) => {
  if (geom.type !== 'GeometryCollection') return geom;
  const polys = [];
  for (const g of geom.geometries) {
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') polys.push(...g.coordinates);
  }
  return { type: 'MultiPolygon', coordinates: polys };
};

/** d3-geo reads rings with the opposite winding as "the globe minus the shape". */
const fixWinding = (fc) => {
  const reverse = (poly) => poly.map((ring) => ring.slice().reverse());
  for (const f of fc.features) {
    if (geoArea(f) <= 2 * Math.PI) continue;
    if (f.geometry.type === 'Polygon') f.geometry.coordinates = reverse(f.geometry.coordinates);
    else if (f.geometry.type === 'MultiPolygon') f.geometry.coordinates = f.geometry.coordinates.map(reverse);
  }
  return fc;
};

(async () => {
  const src = process.env.AC_SRC_FILE
    ? JSON.parse(fs.readFileSync(process.env.AC_SRC_FILE, 'utf8'))
    : JSON.parse(await download(SRC_URL));
  const byNo = new Map(PROFILES.map((p) => [p.ac_number, p]));

  const features = src.features
    .filter((f) => Number(f.properties.AC_NO) > 0)
    .map((f) => {
      const no = Number(f.properties.AC_NO) - AC_OFFSET;
      const p = byNo.get(no);
      const ac = splitReserved(f.properties.AC_NAME);
      const pc = titleCase(splitReserved(f.properties.PC_NAME).name);
      if (!AC_DISTRICT[no]) throw new Error(`No district for AC ${no}`);
      return {
        type: 'Feature',
        properties: {
          AC_NO: no,
          AC_NAME: p ? titleCase(splitReserved(p.constituency).name) : (AC_NAME_FIX[no] || ac.name),
          DIST_NAME: (p && p.district) || AC_DISTRICT[no],
          PC_NAME: (p && p.lok_sabha) || PC_NAME_FIX[pc] || pc,
          ST_NAME: STATE,
          RESERVED: p ? (p.reserved_category || null) : (RESERVED_FIX[no] || ac.reserved),
        },
        geometry: toMultiPolygon(f.geometry),
      };
    })
    .sort((a, b) => a.properties.AC_NO - b.properties.AC_NO);
  if (features.length !== N_AC) throw new Error(`Expected ${N_AC} ACs, got ${features.length}`);
  const nRes = (r) => features.filter((f) => f.properties.RESERVED === r).length;
  if (nRes('SC') !== 29 || nRes('ST') !== 7) throw new Error(`Expected 29 SC + 7 ST seats, got ${nRes('SC')} + ${nRes('ST')}`);

  const acPath = path.join(PUBLIC, 'state_ac.geojson');
  fs.writeFileSync(acPath, JSON.stringify(fixWinding({ type: 'FeatureCollection', features })));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stategeo-'));
  const bin = process.env.MAPSHAPER_BIN || (process.platform === 'win32' ? 'npx.cmd' : 'npx');
  const pre = process.env.MAPSHAPER_BIN ? [] : ['-y', 'mapshaper@0.6'];
  // Windows needs a shell for .cmd shims, and the shell splits unquoted paths
  // on spaces (the repo folder contains one), so quote them there.
  const q = (a) => (process.platform === 'win32' && /\s/.test(a) ? `"${a}"` : a);
  const run = (args) => execFileSync(q(bin), [...pre, ...args.map(q)], { stdio: 'inherit', shell: process.platform === 'win32' });
  run([acPath, '-dissolve', 'DIST_NAME', 'copy-fields=ST_NAME', '-o', path.join(tmp, 'd.geojson'), 'format=geojson']);
  run([acPath, '-dissolve', 'copy-fields=ST_NAME', '-o', path.join(tmp, 's.geojson'), 'format=geojson']);

  for (const [from, to] of [['d.geojson', 'state_districts.geojson'], ['s.geojson', 'state_outline.geojson']]) {
    const fc = fixWinding(JSON.parse(fs.readFileSync(path.join(tmp, from), 'utf8')));
    fc.features.forEach((f) => { f.properties = { ST_NAME: STATE, ...(f.properties.DIST_NAME ? { DIST_NAME: f.properties.DIST_NAME } : {}) }; });
    fs.writeFileSync(path.join(PUBLIC, to), JSON.stringify(fc));
  }
  const R = 6371.0088;
  const d = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'state_districts.geojson'), 'utf8'));
  if (d.features.length !== 28) throw new Error(`Expected 28 districts, got ${d.features.length}`);
  console.log(`${d.features.length} districts:`, d.features.map((f) => `${f.properties.DIST_NAME} ${Math.round(geoArea(f) * R * R)} km²`).join(', '));
})().catch((err) => { console.error(err); process.exit(1); });
