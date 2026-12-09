/**
 * geoPaths — district and assembly-constituency outlines as SVG path strings,
 * for the maps in the client reports.
 *
 * The PDF renderer runs without JavaScript, so maps must arrive as static
 * SVG. The outlines are the same files the dashboard maps load
 * (frontend/public/state_*.geojson), copied to backend/assets/geo. They are
 * projected once (equirectangular, longitude scaled by cos(mid-latitude),
 * which is accurate to well under a pixel at state scale), thinned to points
 * at least `tol` pixels apart, and cached.
 */
const fs = require('fs');
const path = require('path');

const GEO_DIR = path.join(__dirname, '../../assets/geo');
const fileCache = new Map();
const load = (file) => {
    if (!fileCache.has(file)) {
        try { fileCache.set(file, JSON.parse(fs.readFileSync(path.join(GEO_DIR, file), 'utf8'))); }
        catch (err) { console.warn(`[geoPaths] ${file} not loaded: ${err.message}`); fileCache.set(file, null); }
    }
    return fileCache.get(file);
};

const ringsOf = (g) => (g?.type === 'Polygon' ? g.coordinates : g?.type === 'MultiPolygon' ? g.coordinates.flat() : []);

/** Signed area and centroid of a projected ring (shoelace). */
const ringCentroid = (pts) => {
    let a = 0; let cx = 0; let cy = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
        const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
        a += f; cx += (pts[j][0] + pts[i][0]) * f; cy += (pts[j][1] + pts[i][1]) * f;
    }
    return a ? { area: Math.abs(a / 2), x: cx / (3 * a), y: cy / (3 * a) } : { area: 0, x: pts[0][0], y: pts[0][1] };
};

const project = (features, width, tol) => {
    let minLon = Infinity; let maxLon = -Infinity; let minLat = Infinity; let maxLat = -Infinity;
    for (const f of features) for (const r of ringsOf(f.geometry)) for (const [lon, lat] of r) {
        if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
    }
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const s = width / ((maxLon - minLon) * k);
    const P = ([lon, lat]) => [(lon - minLon) * k * s, (maxLat - lat) * s];
    const shapes = features.map((f) => {
        let d = ''; let best = null;
        for (const r of ringsOf(f.geometry)) {
            const pts = [];
            for (const c of r) {
                const p = P(c); const last = pts[pts.length - 1];
                if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= tol) pts.push(p);
            }
            if (pts.length < 3) continue;
            d += `M${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}Z`;
            const c = ringCentroid(pts);
            if (!best || c.area > best.area) best = c;
        }
        return { props: f.properties || {}, d, cx: best ? Math.round(best.x * 10) / 10 : 0, cy: best ? Math.round(best.y * 10) / 10 : 0 };
    });
    return { width, height: Math.round((maxLat - minLat) * s), shapes };
};

const memo = new Map();

/** Every district of the state: { width, height, districts: [{ name, d, cx, cy }] }. */
const stateDistrictMap = (width = 300) => {
    const key = `state:${width}`;
    if (memo.has(key)) return memo.get(key);
    const g = load('state_districts.geojson');
    const out = g ? (() => {
        const p = project(g.features, width, 0.7);
        return { width: p.width, height: p.height, districts: p.shapes.map((x) => ({ name: x.props.DIST_NAME, d: x.d, cx: x.cx, cy: x.cy })) };
    })() : null;
    memo.set(key, out);
    return out;
};

/** The assembly constituencies of one district: { width, height, acs: [{ name, no, d, cx, cy }] }. */
const districtAcMap = (district, width = 240) => {
    const key = `ac:${district}:${width}`;
    if (memo.has(key)) return memo.get(key);
    const g = load('state_ac.geojson');
    const feats = g ? g.features.filter((f) => String(f.properties?.DIST_NAME || '').toLowerCase() === String(district || '').toLowerCase()) : [];
    const out = feats.length ? (() => {
        const p = project(feats, width, 0.6);
        return { width: p.width, height: p.height, acs: p.shapes.map((x) => ({ name: x.props.AC_NAME, no: x.props.AC_NO, d: x.d, cx: x.cx, cy: x.cy })) };
    })() : null;
    memo.set(key, out);
    return out;
};

module.exports = { stateDistrictMap, districtAcMap };
