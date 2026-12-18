#!/usr/bin/env node
/**
 * test_leader_stats_cache.js
 * ─────────────────────────────────────────────────────────────────────
 * Tests the caching in services/leaderMentionService.js:
 *
 *   • computeLeaderMentionStats — the memo (coalescing, TTL, stale-while-
 *     revalidate, tenant isolation, the optional logical `opts.key`)
 *   • the per-post seat-match cache and its text signature
 *
 * Parts 1-3 need no database: a mock model stands in for Grievance and
 * simulates the tenant plugin (rows are filtered by currentVerticals()).
 * Part 4 is READ-ONLY against the real collection and runs only with --db.
 *
 *   node backend/scripts/test_leader_stats_cache.js          mock only
 *   node backend/scripts/test_leader_stats_cache.js --db     also the live
 *                                                            147-seat comparison
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

// Short windows so expiry / stale-while-revalidate can be exercised in real
// time. Must be set before the service is loaded (it reads them at load).
process.env.LEADER_STATS_TTL_MS = '300';
process.env.LEADER_STATS_MAX_AGE_MS = '1200';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const { runWithVerticals, currentVerticals } = require('../src/config/verticals');
const SERVICE_PATH = path.resolve(__dirname, '../src/services/leaderMentionService.js');
const S = require(SERVICE_PATH);

// An in-memory copy of the service with its source transformed (nothing is
// written to disk). Own module state, so its memo starts empty. Used to test
// the failure-handler identity guard in isolation and to prove the test would
// notice if the guard were removed (mutation check).
const loadServiceVariant = (transform) => {
    const m = new Module(SERVICE_PATH, module);
    m.filename = SERVICE_PATH;
    m.paths = Module._nodeModulePaths(path.dirname(SERVICE_PATH));
    m._compile(transform(fs.readFileSync(SERVICE_PATH, 'utf8')), SERVICE_PATH);
    return m.exports;
};
const mustReplace = (src, from, to) => { if (!src.includes(from)) throw new Error(`variant transform did not match: ${from}`); return src.replace(from, to); };

const WITH_DB = process.argv.includes('--db');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0; let fail = 0;
const ok = (cond, msg) => {
    if (cond) { pass += 1; console.log(`  PASS  ${msg}`); } else { fail += 1; console.log(`  FAIL  ${msg}`); }
};
const total = (stats) => [...stats.values()].reduce((a, s) => a + s.total, 0);
const cg = (fn) => runWithVerticals(['cg'], fn);
const mh = (fn) => runWithVerticals(['mh'], fn);

/* ─── mock Grievance model ───────────────────────────────────────────── */

const strLenPath = (expr) => {
    const m = JSON.stringify(expr).match(/"\$type":"\$([^"]+)"/);
    return m ? m[1] : null;
};
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const setPath = (o, p, v) => {
    const ks = p.split('.'); let cur = o;
    ks.slice(0, -1).forEach((k) => { cur[k] = cur[k] || {}; cur = cur[k]; });
    cur[ks[ks.length - 1]] = v;
};

const mkModel = () => {
    const m = { agg: 0, text: 0, textIds: [], pipelines: [], matches: [], failNext: false, delay: 30, db: [], plan: [] };
    const visible = () => { const v = currentVerticals(); return m.db.filter((d) => !v || v.includes(d.vertical)); };

    // The thin pass. Evaluates the $project the service sends (inclusions and
    // the $strLenCP signature) so the test exercises the real pipeline shape.
    m.aggregate = (pipeline) => {
        m.agg += 1; m.pipelines.push(pipeline);
        const match = pipeline[0].$match; m.matches.push(match);
        const proj = pipeline[1].$project;
        const step = m.plan.shift() || {}; // optional per-scan override: { delay, fail }
        return (async () => {
            await sleep(step.delay != null ? step.delay : m.delay);
            if (step.fail || m.failNext) { m.failNext = false; throw new Error('boom'); }
            let rows = visible();
            if (match.platform) rows = rows.filter((d) => d.platform === match.platform);
            return rows.map((d) => {
                const out = { _id: d._id };
                for (const [k, spec] of Object.entries(proj)) {
                    if (spec === 1) { const v = getPath(d, k); if (v !== undefined) setPath(out, k, JSON.parse(JSON.stringify(v))); }
                    else if (spec && spec.$strLenCP) { const v = getPath(d, strLenPath(spec)); out[k] = typeof v === 'string' ? [...v].length : 0; }
                }
                return out;
            });
        })();
    };

    // The text pass.
    m.find = (q) => {
        m.text += 1;
        const run = async () => {
            await sleep(m.delay);
            const ids = q._id.$in;
            const rows = visible().filter((d) => ids.includes(d._id));
            m.textIds.push(...rows.map((r) => r._id));
            return rows.map((d) => JSON.parse(JSON.stringify(d)));
        };
        const c = { select() { return c; }, lean() { return run(); } };
        return c;
    };
    return m;
};

const post = (id, vertical, text, platform = 'x', extra = {}) => ({
    _id: id, vertical, platform, content: { text, full_text: text }, analysis: { sentiment: 'positive' }, posted_by: { handle: 'someone' }, ...extra,
});
const SEAT = 'Pawan Kalyan Pithapuram'; // matches a seat in the roster
const day = (ms) => ({ is_active: true, post_date: { $gte: new Date(ms) } });

(async () => {
    /* ═══ 1. memo behaviour (previously verified checks) ═══════════════ */
    console.log('\n── 1. memo: coalescing, tenants, expiry, stale-while-revalidate, failures ──');
    let M = mk_(); M.db = [post('a1', 'cg', SEAT), post('a2', 'cg', 'Pawan Kalyan visits'), post('a3', 'cg', 'nothing here')];
    const f1 = { is_active: true, post_date: { $gte: new Date('2015-01-01') } };
    const rs = await cg(() => Promise.all([1, 2, 3, 4, 5].map(() => S.computeLeaderMentionStats(M, f1))));
    ok(M.agg === 1, `5 concurrent identical calls share one scan (scans=${M.agg})`);
    ok(rs.every((r) => r === rs[0]), 'all concurrent callers got the same result object');
    const t0 = Date.now(); await cg(() => S.computeLeaderMentionStats(M, f1));
    ok(M.agg === 1 && Date.now() - t0 < 20, 'sequential same-filter call is served from cache with no DB access');

    M.db.push(post('a4', 'cg', 'Pawan Kalyan again', 'facebook'));
    const rx = await cg(() => S.computeLeaderMentionStats(M, { ...f1, platform: 'x' }));
    const rf = await cg(() => S.computeLeaderMentionStats(M, { ...f1, platform: 'facebook' }));
    ok(total(rx) === 2, `platform=x result computed (total=${total(rx)})`);
    ok(total(rf) === 1 && rf !== rx, `platform=facebook result is separate (total=${total(rf)})`);

    const fetchedA1 = M.textIds.filter((i) => i === 'a1').length;
    await cg(() => S.computeLeaderMentionStats(M, { ...f1, platform: 'x', extra: 1 }));
    ok(M.textIds.filter((i) => i === 'a1').length === fetchedA1 && fetchedA1 === 1,
        `post text fetched once only across different filters (a1 fetches=${M.textIds.filter((i) => i === 'a1').length})`);

    M = mk_(); M.db = [post('c1', 'cg', SEAT), post('m1', 'mh', SEAT), post('m2', 'mh', SEAT)];
    const fT = { is_active: true };
    const rCg = await cg(() => S.computeLeaderMentionStats(M, fT));
    const rMh = await mh(() => S.computeLeaderMentionStats(M, fT));
    ok(total(rCg) === 1 && total(rMh) === 2, `identical filter, different tenants -> separate results (cg=${total(rCg)}, mh=${total(rMh)})`);
    const rCg2 = await cg(() => S.computeLeaderMentionStats(M, fT));
    ok(rCg2 === rCg, 'same tenant + filter reuses its own cached result');
    ok(total(rCg2) === 1, 'cg tally never includes mh posts');

    M = mk_(); M.db = [post('s1', 'cg', SEAT)];
    const fS = { is_active: true, k: 'swr' };
    const first = await cg(() => S.computeLeaderMentionStats(M, fS));
    M.db.push(post('s2', 'cg', SEAT));
    await sleep(350); // past TTL (300), below max age (1200)
    const t1 = Date.now(); const stale = await cg(() => S.computeLeaderMentionStats(M, fS));
    ok(stale === first && Date.now() - t1 < 20, 'after TTL: stale result returned immediately');
    ok(M.agg === 2, `after TTL: exactly one background refresh started (scans=${M.agg})`);
    await cg(() => S.computeLeaderMentionStats(M, fS));
    ok(M.agg === 2, 'concurrent callers during refresh do not start another scan');
    await sleep(200);
    const fresh = await cg(() => S.computeLeaderMentionStats(M, fS));
    ok(total(fresh) === 2, `after background refresh the new data is visible (total=${total(fresh)})`);
    await sleep(1300); M.db.push(post('s3', 'cg', SEAT));
    const t2 = Date.now(); const waited = await cg(() => S.computeLeaderMentionStats(M, fS));
    ok(total(waited) === 3 && Date.now() - t2 >= 30, `beyond max-age the caller waits for a fresh scan (total=${total(waited)})`);

    M = mk_(); M.db = [post('f1', 'cg', SEAT)]; M.failNext = true;
    const fF = { is_active: true, k: 'fail' };
    let threw = false; try { await cg(() => S.computeLeaderMentionStats(M, fF)); } catch (e) { threw = true; }
    ok(threw, 'first-ever scan failure surfaces as an error to the caller');
    const retry = await cg(() => S.computeLeaderMentionStats(M, fF));
    ok(total(retry) === 1, 'failure is not cached: next call retries and succeeds');
    await sleep(350); M.failNext = true;
    const stale2 = await cg(() => S.computeLeaderMentionStats(M, fF));
    await sleep(150);
    ok(stale2 === retry, 'failed background refresh keeps serving the last good result');
    ok((await cg(() => S.computeLeaderMentionStats(M, fF))) === retry, 'and does not throw to callers');

    /* ═══ 2. F1: logical key for rolling date windows ══════════════════ */
    console.log('\n── 2. F1: opts.key for rolling date bounds ──');
    const KEY = 'cintel:leaderboard:v3:leader:365:::::';
    M = mk_(); M.db = [post('k1', 'cg', SEAT)];
    const base = Date.now() - 365 * 864e5;
    const rk = await cg(() => Promise.all([0, 1, 2, 3, 4].map((n) => S.computeLeaderMentionStats(M, day(base - n), { key: KEY }))));
    ok(M.agg === 1, `5 concurrent calls with DIFFERENT millisecond bounds + same key share one scan (scans=${M.agg})`);
    ok(rk.every((r) => r === rk[0]), 'they all receive the same result object');
    await cg(() => S.computeLeaderMentionStats(M, day(base - 99), { key: KEY }));
    ok(M.agg === 1, 'a later call with yet another bound reuses the cached entry');

    // refresh uses the newest bound
    M = mk_(); M.db = [post('r1', 'cg', SEAT)];
    const K2 = 'k-refresh';
    const b0 = 1000000000000; const b1 = b0 + 5 * 3600 * 1000 + 7; // odd ms on purpose
    const r0 = await cg(() => S.computeLeaderMentionStats(M, day(b0), { key: K2 }));
    M.db.push(post('r2', 'cg', SEAT));
    await sleep(350);
    const sr = await cg(() => S.computeLeaderMentionStats(M, day(b1), { key: K2 }));
    ok(sr === r0, 'after TTL the stale entry is served immediately for the new bound');
    await sleep(200);
    ok(M.agg === 2 && M.matches[1].post_date.$gte.getTime() === b1, `the refresh scanned with the NEWEST bound (${M.matches[1].post_date.$gte.getTime() === b1})`);
    ok(total(await cg(() => S.computeLeaderMentionStats(M, day(b1), { key: K2 }))) === 2, 'refreshed result includes the new data');

    // exact semantics
    M = mk_(); M.db = [post('e1', 'cg', SEAT)];
    const odd = new Date(base - 7);
    await cg(() => S.computeLeaderMentionStats(M, day(odd.getTime()), { key: 'k-exact' }));
    ok(M.matches[0].post_date.$gte.getTime() === odd.getTime(), 'nothing is rounded: the scan receives the caller\'s exact millisecond bound');

    // tenants
    M = mk_(); M.db = [post('t1', 'cg', SEAT), post('t2', 'mh', SEAT), post('t3', 'mh', SEAT)];
    const kc = await cg(() => S.computeLeaderMentionStats(M, day(base), { key: 'same-key' }));
    const km = await mh(() => S.computeLeaderMentionStats(M, day(base - 1), { key: 'same-key' }));
    ok(total(kc) === 1 && total(km) === 2, `same logical key, different tenants stay isolated (cg=${total(kc)}, mh=${total(km)})`);
    ok((await cg(() => S.computeLeaderMentionStats(M, day(base - 2), { key: 'same-key' }))) === kc, 'and each tenant reuses its own entry');

    // no key: previous behaviour preserved
    M = mk_(); M.db = [post('n1', 'cg', SEAT)];
    await cg(() => Promise.all([0, 1, 2, 3, 4].map((n) => S.computeLeaderMentionStats(M, day(base - n)))));
    ok(M.agg === 5, `without opts.key, different millisecond bounds are separate entries as before (scans=${M.agg})`);
    M = mk_(); M.db = [post('n2', 'cg', SEAT)];
    // (own bound: the memo is module-global, so reusing `base` would hit the entry created just above)
    await cg(() => Promise.all([0, 1, 2].map(() => S.computeLeaderMentionStats(M, day(base - 777)))));
    ok(M.agg === 1, 'without opts.key, identical matches still share one scan');

    // key hygiene
    M = mk_(); M.db = [post('h1', 'cg', SEAT), post('h2', 'cg', SEAT, 'facebook')];
    const ka = await cg(() => S.computeLeaderMentionStats(M, day(base), { key: 'A' }));
    const kb = await cg(() => S.computeLeaderMentionStats(M, day(base), { key: 'B' }));
    ok(M.agg === 2 && ka !== kb, 'different logical keys never share an entry');
    const kp = await cg(() => S.computeLeaderMentionStats(M, { ...day(base), platform: 'facebook' }, { key: 'A' }));
    ok(M.agg === 3 && total(kp) === 1, 'same key but a different non-date filter is still a separate entry (masked-match hash)');

    /* ═══ 3. F2: per-post cache validated by a text signature ══════════ */
    console.log('\n── 3. F2: text signature ──');
    M = mk_(); M.db = [post('p1', 'cg', SEAT), post('p2', 'cg', SEAT), post('p3', 'cg', 'no leader here')];
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, v: 1 }));
    const proj = M.pipelines[0][1].$project;
    const strLens = Object.entries(proj).filter(([, v]) => v && v.$strLenCP).map(([, v]) => strLenPath(v)).sort();
    ok(JSON.stringify(strLens) === JSON.stringify(['content.full_text', 'content.text', 'content.translated_text']),
        `thin pass asks the SERVER for the lengths of text, full_text and translated_text (${strLens.join(', ')})`);
    ok(proj['content.text'] === undefined && proj['content.full_text'] === undefined && proj['content.translated_text'] === undefined,
        'thin pass does not transfer any post text');
    ok(M.pipelines[0][0].$match && Object.keys(proj).every((k) => k !== 'content'), 'thin pass is a $match + $project pipeline');
    ok(M.textIds.slice().sort().join() === 'p1,p2,p3', `first scan fetched the text of every post once (${M.textIds.join(',')})`);

    const textBefore = M.textIds.length;
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, v: 2 }));
    ok(M.textIds.length === textBefore, 'unchanged posts: a second scan (new filter) fetches NO text');

    // changed length -> only the affected post
    M.db.find((d) => d._id === 'p2').content = { text: `${SEAT} plus a much longer edited body`, full_text: `${SEAT} plus a much longer edited body` };
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, v: 3 }));
    ok(M.textIds.slice(textBefore).join() === 'p2', `changed text length re-fetches ONLY the affected post (${M.textIds.slice(textBefore).join()})`);

    // translated_text arrives later
    M = mk_(); M.db = [{ _id: 'tr1', vertical: 'cg', platform: 'x', content: { text: 'telugu text only', full_text: 'telugu text only' }, analysis: { sentiment: 'positive' }, posted_by: { handle: 'z' } }];
    const trA = await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'tr1' }));
    M.db[0].content.translated_text = SEAT;
    const trB = await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'tr2' }));
    ok(total(trA) === 0 && total(trB) === 1, `translated_text added after the first match is picked up (before=${total(trA)}, after=${total(trB)})`);
    const fetchedTr = M.textIds.length;
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'tr3' }));
    ok(M.textIds.length === fetchedTr, 'and once matched it is not fetched again');

    // text that starts missing entirely
    M = mk_(); M.db = [{ _id: 'em1', vertical: 'cg', platform: 'x', content: {}, analysis: { sentiment: 'positive' }, posted_by: { handle: 'z' } }];
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'em1' }));
    M.db[0].content = { text: SEAT, full_text: SEAT };
    const emB = await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'em2' }));
    ok(total(emB) === 1, 'a post that had no text at first is matched once text appears');

    // author handle is part of the signature
    M = mk_(); M.db = [post('au1', 'cg', SEAT)];
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'au1' }));
    const baseFetches = M.textIds.length;
    M.db[0].posted_by.handle = 'someone_else';
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'au2' }));
    ok(M.textIds.length === baseFetches + 1, 'a changed author handle re-matches the post (own-handle exclusion depends on it)');

    // documented limitation + TTL fallback
    M = mk_(); M.db = [post('lim1', 'cg', 'Pawan Kalyan Pithapuram')];
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'lim1' }));
    M.db[0].content = { text: 'Pawan Kalyan Pithapuram'.replace('Pithapuram', 'Xxxxxxxxxx'), full_text: 'Pawan Kalyan Pithapuram'.replace('Pithapuram', 'Xxxxxxxxxx') }; // same length
    await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'lim2' }));
    ok(M.textIds.filter((i) => i === 'lim1').length === 1,
        'KNOWN LIMITATION: a same-length substitution is NOT detected before the TTL (post not re-fetched)');
    const realNow = Date.now; Date.now = () => realNow() + 7 * 3600 * 1000;
    try {
        await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: 'lim3' }));
        ok(M.textIds.filter((i) => i === 'lim1').length === 2,
            'TTL fallback: after 6 h the entry is re-fetched and re-matched, picking up even a same-length edit');
    } finally { Date.now = realNow; }

    /* ═══ 3b. F3: eviction and failure handling ════════════════════════ */
    console.log('\n── 3b. F3: in-flight entries, failures, LRU ──');
    const countFor = (M, k) => M.matches.filter((x) => x.k === k).length;
    const flood = (M, n, tag) => Promise.all(Array.from({ length: n }, (_, i) => cg(() => S.computeLeaderMentionStats(M, { is_active: true, flood: `${tag}${i}` }))));

    // an in-flight entry is not evicted, and a second caller joins it
    M = mk_(); M.db = [post('ev1', 'cg', SEAT)]; M.plan = [{ delay: 800 }];
    const evA = { is_active: true, k: 'EV-A' };
    const evFirst = cg(() => S.computeLeaderMentionStats(M, evA));
    await sleep(20);
    await flood(M, 41, 'a');                                  // 41 other keys while EV-A is still scanning
    const evSecond = cg(() => S.computeLeaderMentionStats(M, evA));
    const [evR1, evR2] = await Promise.all([evFirst, evSecond]);
    ok(countFor(M, 'EV-A') === 1, `in-flight entry survives 41 other keys; the second caller JOINS it (scans for the key=${countFor(M, 'EV-A')})`);
    ok(evR1 === evR2 && total(evR1) === 1, 'both callers receive the same result from the single scan');

    // the cap is soft: nothing in flight is evicted just to enforce it
    M = mk_(); M.db = [post('sc1', 'cg', SEAT)]; M.delay = 300;
    const slow = (i) => cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: `SOFT-${i}` }));
    const firstWave = Array.from({ length: 45 }, (_, i) => slow(i));
    await sleep(30);
    const secondWave = Array.from({ length: 45 }, (_, i) => slow(i));
    await Promise.all([...firstWave, ...secondWave]);
    ok(M.agg === 45, `45 distinct in-flight keys (cap is 40): none evicted, every second caller joined (scans=${M.agg}, expected 45)`);

    // LRU: a frequently used entry survives; the coldest completed entry goes
    M = mk_(); M.db = [post('lru1', 'cg', SEAT)]; M.delay = 5;
    const COLD = { is_active: true, k: 'LRU-COLD' }; const HOT = { is_active: true, k: 'LRU-HOT' };
    await cg(() => S.computeLeaderMentionStats(M, COLD));
    await cg(() => S.computeLeaderMentionStats(M, HOT));
    for (let i = 0; i < 40; i++) {
        await cg(() => S.computeLeaderMentionStats(M, { is_active: true, k: `LRU-${i}` }));
        await cg(() => S.computeLeaderMentionStats(M, HOT));                       // HOT keeps being used
    }
    const hotBefore = countFor(M, 'LRU-HOT'); const coldBefore = countFor(M, 'LRU-COLD');
    await cg(() => S.computeLeaderMentionStats(M, HOT));
    await cg(() => S.computeLeaderMentionStats(M, COLD));
    ok(countFor(M, 'LRU-HOT') === hotBefore, 'LRU: the frequently used entry survived 40 other keys (no rescan)');
    ok(countFor(M, 'LRU-COLD') === coldBefore + 1, 'LRU: the least recently used entry was the one evicted (rescanned)');

    // an entry that is hit while a refresh is running stays consistent
    M = mk_(); M.db = [post('lt1', 'cg', SEAT)];
    const LT = { is_active: true, k: 'LRU-TOUCH' };
    const lt0 = await cg(() => S.computeLeaderMentionStats(M, LT));
    await sleep(350); M.plan = [{ delay: 200 }];
    const ltStale = await cg(() => S.computeLeaderMentionStats(M, LT));        // triggers a background refresh
    const ltJoin = await cg(() => S.computeLeaderMentionStats(M, LT));         // touches the entry while it is building
    await sleep(300);
    ok(ltStale === lt0 && ltJoin === lt0 && countFor(M, 'LRU-TOUCH') === 2, `touching an entry mid-refresh does not start another scan (scans=${countFor(M, 'LRU-TOUCH')}, expected 2)`);
    const ltFresh = await cg(() => S.computeLeaderMentionStats(M, LT));
    ok(ltFresh !== lt0 && countFor(M, 'LRU-TOUCH') === 2, 'and the refreshed result is stored on that same entry');

    // An older failing scan must not delete a NEWER entry for the same key.
    // With in-flight entries protected this cannot be reached through the
    // public API any more, so the identity guard is tested in isolation:
    // a variant with ONLY the in-flight protection disabled recreates the old
    // situation (the failing scan's entry is evicted and replaced).
    const scenarioB = async (svc) => {
        const Mb = mk_(); Mb.db = [post('b1', 'cg', SEAT)];
        Mb.plan = [{ delay: 1000, fail: true }];                                 // e1: slow, will fail (while the newer entry is still within the test's 1.2 s max-age)
        const key = { is_active: true, k: 'GUARD' };
        const p1 = runWithVerticals(['cg'], () => svc.computeLeaderMentionStats(Mb, key)).then(() => 'ok', () => 'failed');
        await sleep(20);
        await Promise.all(Array.from({ length: 41 }, (_, i) => runWithVerticals(['cg'], () => svc.computeLeaderMentionStats(Mb, { is_active: true, g: i }))));
        Mb.plan.unshift({ delay: 50 });                                          // a newer scan for the same key: fast, succeeds
        let r2 = null;
        try { r2 = await runWithVerticals(['cg'], () => svc.computeLeaderMentionStats(Mb, key)); } catch (e) { r2 = null; }
        const failed = await p1;                                                 // e1 has now failed and run its catch handler
        const before = Mb.matches.filter((x) => x.k === 'GUARD').length;
        const t = Date.now();
        const third = await runWithVerticals(['cg'], () => svc.computeLeaderMentionStats(Mb, key));
        return { r2, third, failed, waitedMs: Date.now() - t, rescans: Mb.matches.filter((x) => x.k === 'GUARD').length - before };
    };
    // (Judged by whether the caller gets the SAME cached object back, not by
    //  scan counts: after the long wait the entry may legitimately be stale and
    //  refresh in the background, which is not what the guard is about.)
    const noProtect = (src) => mustReplace(src, 'if (v !== keep && !v.building) statsMemo.delete(k);', 'if (v !== keep) statsMemo.delete(k);');
    const guarded = await scenarioB(loadServiceVariant(noProtect));
    ok(guarded.failed === 'failed' && guarded.r2 && total(guarded.r2) === 1 && guarded.third === guarded.r2,
        'identity guard: after the OLD scan failed, the NEWER successful entry for the same key is still served (same cached object)');
    const unguarded = await scenarioB(loadServiceVariant((src) => noProtect(mustReplace(src, 'if (!e.stats && statsMemo.get(key) === e) statsMemo.delete(key);', 'if (!e.stats) statsMemo.delete(key);'))));
    ok(unguarded.r2 && unguarded.third !== unguarded.r2 && unguarded.rescans >= 1,
        `mutation check: with the guard removed the SAME test loses the newer entry (a new scan was needed: rescans=${unguarded.rescans}), so the test is meaningful`);
    // Real service: the late joiner shares the failing scan (and its error); the
    // failure is contained and the next call starts exactly one fresh scan.
    const full = await scenarioB(S);
    ok(full.failed === 'failed' && full.r2 === null, 'real service: a second caller for the in-flight key joins that scan (and sees its failure), no duplicate scan');
    ok(full.rescans === 1 && total(full.third) === 1, `real service: after the failure the next call starts exactly one fresh scan and succeeds (rescans=${full.rescans})`);

    /* ═══ 4. live read-only comparison (--db) ══════════════════════════ */
    if (WITH_DB) {
        console.log('\n── 4. live comparison, READ-ONLY (--db) ──');
        const mongoose = require('mongoose');
        const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
        await mongoose.connect(process.env.MONGODB_URI, dbName ? { dbName } : undefined);
        const Grievance = require('../src/models/Grievance');
        const match = { is_active: true };

        // The ORIGINAL algorithm, verbatim: stream every post with its full
        // text and tally it in-process.
        const orig = new Map();
        const cursor = Grievance.find(match)
            .select('content.text content.full_text content.translated_text posted_by.handle analysis.sentiment analysis.target_entity analysis.target_entity_canonical analysis.target_tone complaint.priority')
            .lean().batchSize(1000).cursor();
        for await (const p of cursor) {
            const hits = S.candidatesInPost(p);
            if (!hits.size) continue;
            const hp = ['high', 'critical'].includes(p.complaint?.priority);
            for (const [seat, via] of hits) {
                const st = orig.get(seat) || { total: 0, positive: 0, negative: 0, neutral: 0, high_priority: 0, via_person: 0, via_seat: 0 };
                const ek = S.ENTITY_KEY_BY_SEAT[seat];
                const sent = ek ? S.toneTowardLeader(p.analysis, ek) : p.analysis?.sentiment;
                st.total += 1;
                if (sent === 'positive') st.positive += 1; else if (sent === 'negative') st.negative += 1; else st.neutral += 1;
                if (hp) st.high_priority += 1;
                if (via.person) st.via_person += 1;
                if (via.seat) st.via_seat += 1;
                orig.set(seat, st);
            }
        }
        const now = await S.computeLeaderMentionStats(Grievance, match);
        let diffs = 0;
        for (const k of new Set([...orig.keys(), ...now.keys()])) if (JSON.stringify(orig.get(k)) !== JSON.stringify(now.get(k))) diffs += 1;
        ok(diffs === 0 && orig.size > 0, `original algorithm vs new: ${orig.size} seats vs ${now.size} seats, ${diffs} differences`);

        // The real server must accept the signature expressions and return ints.
        const thin = await Grievance.aggregate([{ $match: match }, { $limit: 200 }, { $project: { _tl: { $strLenCP: { $cond: [{ $eq: [{ $type: '$content.text' }, 'string'] }, '$content.text', ''] } }, _rl: { $strLenCP: { $cond: [{ $eq: [{ $type: '$content.translated_text' }, 'string'] }, '$content.translated_text', ''] } } } }]);
        ok(thin.length > 0 && thin.every((r) => Number.isInteger(r._tl) && Number.isInteger(r._rl)), 'server accepts the $strLenCP signature; missing fields count as 0 (no errors)');
        await mongoose.disconnect();
    }

    console.log(`\n  ${pass} passed, ${fail} failed`);
    if (!WITH_DB) console.log('  (run with --db to also run the live 147-seat comparison)\n');
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });

function mk_() { return mkModel(); }
