// Offline test of the Facebook media reader and the picture copies. Usage: node scripts/test_media_cache.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.MEDIA_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
const axios = require('axios');
let asked = []; let type = 'image/jpeg'; let fail = false;
axios.get = async (url) => { asked.push(url); if (fail) throw new Error('403'); return { headers: { 'content-type': type }, data: Buffer.from('picture') }; };
const { fetchCopy, keepPictures, pathFor } = require('../src/utils/mediaCache');
const { extractPostMedia } = require('../src/services/rapidApiFacebookService');

const oe = (days) => Math.floor(Date.now() / 1000 + days * 86400).toString(16);
const pic = (name, days = 4, host = 'scontent-a.xx.fbcdn.net') => `https://${host}/v/t39/${name}?stp=x&oe=${oe(days)}`;
const proxied = (u) => `/api/media/stream?url=${encodeURIComponent(u)}`;

(async () => {
    // What is saved for each kind of post
    const page = 'https://www.facebook.com/reel/1/';
    assert.deepStrictEqual(extractPostMedia({ video: page, video_files: { video_sd_file: 'https://v.fbcdn.net/a.mp4' }, video_thumbnail: 'https://s.fbcdn.net/t.jpg' }),
        [{ type: 'video', url: 'https://v.fbcdn.net/a.mp4', video_url: 'https://v.fbcdn.net/a.mp4', preview: 'https://s.fbcdn.net/t.jpg', preview_url: 'https://s.fbcdn.net/t.jpg' }]);
    assert.strictEqual(extractPostMedia({ thumbnail_uri: 'https://s.fbcdn.net/t.jpg', browser_video: { sd_url: 'https://v.fbcdn.net/b.mp4' } })[0].video_url, 'https://v.fbcdn.net/b.mp4');
    assert.deepStrictEqual(extractPostMedia({ album_preview: [{ image_file_uri: 'https://s.fbcdn.net/1.jpg' }, { image_file_uri: 'https://s.fbcdn.net/2.jpg' }] }).map((m) => m.url), ['https://s.fbcdn.net/1.jpg', 'https://s.fbcdn.net/2.jpg']);
    assert.strictEqual(extractPostMedia({ image: { uri: 'https://s.fbcdn.net/1.jpg' } })[0].type, 'photo');
    assert.deepStrictEqual(extractPostMedia({ video: page }), [], 'the page of a reel is not a picture');

    // A picture is copied once, and still served after its link has expired
    const file = await fetchCopy(pic('1_n.jpg'));
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'picture');
    assert.strictEqual(await fetchCopy(proxied(pic('1_n.jpg', -1, 'scontent-b.xx.fbcdn.net'))), file);
    assert.strictEqual(asked.length, 1);
    // An expired link without a copy is not asked for; two requests at once make one download
    assert.strictEqual(await fetchCopy(pic('2_n.jpg', -1)), null);
    await Promise.all([fetchCopy(pic('3_n.jpg')), fetchCopy(pic('3_n.jpg'))]);
    assert.strictEqual(asked.length, 2);
    // Only pictures of these hosts, and never a path outside the folder
    for (const u of ['https://evil.com/a.jpg', 'https://notfbcdn.net/a.jpg', 'https://v.fbcdn.net/a.mp4', 'https://s.fbcdn.net/..%2f..%2fx.jpg', 'https://pbs.twimg.com/a.jpg', '', null]) assert.strictEqual(pathFor(u), null, String(u));
    // An error page or a failed download leaves nothing behind and does not throw
    type = 'text/html'; assert.strictEqual(await fetchCopy(pic('4_n.jpg')), null);
    fail = true; await keepPictures([{ url: pic('5_n.jpg'), preview_url: pic('5_n.jpg') }, null, {}]); await keepPictures(undefined);
    assert.deepStrictEqual(fs.readdirSync(process.env.MEDIA_CACHE_DIR).sort(), ['1_n.jpg', '3_n.jpg']);
    fs.rmSync(process.env.MEDIA_CACHE_DIR, { recursive: true });
    console.log('media cache: all checks passed');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
