// Offline test of the YouTube search cooldown / 429 backoff in blugateClient.
// No network (axios adapter replaced) and no real waiting (virtual clock).
// Usage: node scripts/test_youtube_cooldown.js
const path = require('path');
const fs = require('fs');
const util = require('util');
const { execFileSync } = require('child_process');
const dir = path.join(__dirname, '..');

Object.assign(process.env, { BLUGATE_API_KEY: 'BGKEY-secret-1111', BLUGATE_CLIENT_CODE: 'BGCLIENT-secret-2222', BLUGATE_FALLBACK_ENABLED: 'false' });
delete process.env.YOUTUBE_SEARCH_MIN_INTERVAL_MS;
delete process.env.BLUGATE_BASE_URL;

const logs = [];
for (const m of ['log', 'warn', 'error', 'info', 'debug']) {
    console[m] = (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : util.inspect(x, { depth: 4 }))).join(' '));
}
const out = (s) => process.stdout.write(`${s}\n`);

const axios = require(path.join(dir, 'node_modules/axios'));
const bg = require(path.join(dir, 'src/services/blugateClient'));
const yt = bg.__youtube;

// Virtual time: sleeping just advances the clock.
let t = 1000000;
const sleeps = [];
yt.clock.now = () => t;
yt.clock.sleep = async (ms) => { sleeps.push(ms); t += ms; await Promise.resolve(); };

const calls = [];            // { path, start, end }
let active = 0; let maxActive = 0;
let script = () => ({ status: 200, body: { items: [] } });
axios.defaults.adapter = async (config) => {
    const rec = { path: new URL(config.url).pathname.replace(/^.*\/gateway\//, ''), start: t };
    calls.push(rec);
    active += 1; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setImmediate(r));          // let concurrent callers pile up
    active -= 1;
    const r = script(rec);
    rec.end = t;
    const response = { data: Buffer.from(JSON.stringify(r.body)), status: r.status, statusText: String(r.status), headers: { 'content-type': 'application/json', ...(r.headers || {}) }, config, request: {} };
    if (r.status >= 400) throw new axios.AxiosError(`Request failed with status code ${r.status}`, 'ERR_BAD_RESPONSE', config, {}, response);
    return response;
};

let pass = 0; let fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass += 1; else fail += 1; out(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : `  -- ${detail}`}`); };
const reset = (s) => { calls.length = 0; sleeps.length = 0; logs.length = 0; maxActive = 0; active = 0; yt.state.lastEndAt = 0; script = s || (() => ({ status: 200, body: { items: [] } })); };
const R429 = (extra = {}) => ({ status: 429, body: { error: 'Too many gateway requests', ...(extra.body || {}) }, headers: extra.headers });
const search = () => bg.get('youtube', 'search', { part: 'snippet', q: 'x' });
const gaps = () => calls.slice(1).map((c, i) => c.start - calls[i].start);

(async () => {
    // 1. consecutive requests are 5 s apart
    reset();
    await search(); await search(); await search();
    ok('1. consecutive searches are >= 5s apart', calls.length === 3 && gaps().every((g) => g >= 5000), JSON.stringify(gaps()));

    // 2. concurrent requests are serialised
    reset();
    await Promise.all([search(), search(), search(), search()]);
    ok('2. concurrent searches never overlap', maxActive === 1 && calls.length === 4, `maxActive=${maxActive}`);
    ok('2b. concurrent searches are still spaced', gaps().every((g) => g >= 5000), JSON.stringify(gaps()));

    // 3. other platforms and other YouTube endpoints are not delayed
    reset();
    await bg.get('twitter', 'search-v2', { query: 'a' });
    await bg.get('facebook', 'search/posts', { query: 'a' });
    await bg.get('instagram', 'user/posts', { username: 'a' });
    await bg.get('youtube', 'videos', { id: 'a' });
    await bg.get('youtube', 'channels', { id: 'a' });
    ok('3. X / Facebook / Instagram / YouTube non-search: no waiting', sleeps.length === 0 && calls.length === 5, `sleeps=${JSON.stringify(sleeps)}`);
    reset();
    await search();
    await bg.get('twitter', 'search-v2', { query: 'a' });
    ok('3b. a non-YouTube call right after a YouTube search is not delayed', sleeps.length === 0);

    // 4. first and second 429 back off 15s then 30s
    reset((rec) => (calls.length <= 2 ? R429() : { status: 200, body: { items: [1] } }));
    const r4 = await search();
    ok('4. 429, 429, then success: waits 15s then 30s', r4.data.items.length === 1 && calls.length === 3 && sleeps.filter((s) => s >= 15000).join() === '15000,30000', JSON.stringify(sleeps));
    ok('4b. 429 and retry attempts are logged', logs.some((l) => /429 on \/search/.test(l)) && logs.some((l) => /retrying \/search in 15s/.test(l)) && logs.some((l) => /retrying \/search in 30s/.test(l)));

    // 4c. retries are bounded and the final failure is logged
    reset(() => R429());
    let err = null; try { await search(); } catch (e) { err = e; }
    ok('4c. gives up after 3 attempts with the 429', err && err.response && err.response.status === 429 && calls.length === 3);
    ok('4d. final failure is logged', logs.some((l) => /giving up on \/search/.test(l)));

    // 5. Retry-After respected when longer than the backoff, ignored when shorter
    reset((rec) => (calls.length === 1 ? R429({ body: { retryAfterSec: 40 } }) : { status: 200, body: {} }));
    await search();
    ok('5. body retryAfterSec 40 > 15 is used', sleeps.includes(40000), JSON.stringify(sleeps));
    reset((rec) => (calls.length === 1 ? R429({ headers: { 'retry-after': '45' } }) : { status: 200, body: {} }));
    await search();
    ok('5b. Retry-After header 45 > 15 is used', sleeps.includes(45000), JSON.stringify(sleeps));
    reset((rec) => (calls.length === 1 ? R429({ body: { retryAfterSec: 3 } }) : { status: 200, body: {} }));
    await search();
    ok('5c. retryAfterSec 3 < 15 keeps the 15s backoff', sleeps.includes(15000) && !sleeps.includes(3000), JSON.stringify(sleeps));
    reset(() => R429({ body: { retryAfterSec: 300 } }));
    err = null; try { await search(); } catch (e) { err = e; }
    ok('5d. a retry delay over 60s is not slept through', err && calls.length === 1 && !sleeps.some((s) => s >= 60000));

    // 6. retries also respect the normal cooldown
    reset((rec) => (calls.length === 1 ? R429() : { status: 200, body: {} }));
    process.env.YOUTUBE_SEARCH_MIN_INTERVAL_MS = '20000';       // longer than the 15s backoff
    await search();
    delete process.env.YOUTUBE_SEARCH_MIN_INTERVAL_MS;
    ok('6. retry start is >= cooldown after the failed attempt', calls.length === 2 && calls[1].start - calls[0].end >= 20000, `gap=${calls[1] && calls[0] ? calls[1].start - calls[0].end : 'n/a'}`);

    // 7. a failed request does not block the next one
    reset((rec) => (calls.length === 1 ? { status: 400, body: { error: 'bad' } } : { status: 200, body: { ok: 1 } }));
    const [a, b] = await Promise.allSettled([search(), search()]);
    ok('7. a failure does not block the queue', a.status === 'rejected' && b.status === 'fulfilled');
    reset(() => ({ status: 429, body: { error: { message: 'Quota exceeded for quota metric per day' } } }));
    err = null; try { await search(); } catch (e) { err = e; }
    reset();
    const after = await search();
    ok('7b. after a failed (non-retried) search the queue still works', !!err && after.status === 200 && calls.length === 1);

    // 7c. no credentials in logs
    ok('7c. no secrets in logs', !logs.some((l) => /BGKEY-secret|BGCLIENT-secret/.test(l)));

    // 8. the three keyword variants are untouched
    const gsPath = path.join(dir, 'src/services/grievanceService.js');
    const src = fs.readFileSync(gsPath, 'utf8');
    const m = src.match(/const generateKeywordVariants = \(keyword\) => \{[\s\S]*?\n\};/);
    const variants = m ? new Function(`${m[0]}; return generateKeywordVariants;`)()('Pawan Kalyan') : null;
    ok('8. variants are @kw, #kw, kw', JSON.stringify(variants) === JSON.stringify(['@Pawan Kalyan', '#Pawan Kalyan', 'Pawan Kalyan']), JSON.stringify(variants));
    let diff = '';
    try { diff = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', 'src/services/grievanceService.js', 'src/services/youtube.service.js'], { cwd: dir }).toString().trim(); } catch (_) { diff = '(git unavailable)'; }
    ok('8b. grievanceService.js and youtube.service.js are unmodified', diff === '', diff);

    out(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { out(`ERROR ${e.stack}`); process.exit(2); });
