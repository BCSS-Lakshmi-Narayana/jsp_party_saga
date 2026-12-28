/**
 * Our own copy of Facebook and Instagram pictures.
 *
 * Their picture links stop working after about 4 days, so a stored link alone leaves an empty card.
 * A picture is copied to disk when its post is saved (or first viewed) and served from there by
 * /api/media/stream, under the same stored link. The file name in the link is unique to the picture
 * and survives when the rest of the link changes. Videos are not copied.
 */
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const DIR = process.env.MEDIA_CACHE_DIR || path.resolve(__dirname, '../../media-cache');
const MAX_BYTES = 10 * 1024 * 1024;
const PROXY_PREFIX = '/api/media/stream?url=';

/** Where the copy of this picture belongs, or null when the link is not a Facebook / Instagram picture. */
const pathFor = (link) => {
    try {
        const raw = String(link || '');
        const url = new URL(raw.startsWith(PROXY_PREFIX) ? decodeURIComponent(raw.slice(PROXY_PREFIX.length)) : raw);
        const name = path.posix.basename(url.pathname);
        if (!/(^|\.)(fbcdn\.net|cdninstagram\.com)$/i.test(url.hostname) || !/^[\w.-]+\.(jpe?g|png|webp)$/i.test(name)) return null;
        const expiresAt = parseInt(url.searchParams.get('oe') || '', 16) * 1000;      // hex seconds, part of every such link
        return { url: url.href, file: path.join(DIR, name), expired: expiresAt < Date.now() };
    } catch (_) {
        return null;
    }
};

const pending = new Map();

/** The path of our copy, fetching it first when needed. Null when it is not a picture we keep or it can't be fetched. */
const fetchCopy = async (link) => {
    const target = pathFor(link);
    if (!target) return null;
    if (fs.existsSync(target.file)) return target.file;
    if (target.expired) return null;
    if (!pending.has(target.file)) {
        pending.set(target.file, (async () => {
            const res = await axios.get(target.url, { responseType: 'arraybuffer', timeout: 20000, maxContentLength: MAX_BYTES, headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.facebook.com/' } });
            if (!/^image\//i.test(res.headers['content-type'] || '')) return null;
            await fs.promises.mkdir(DIR, { recursive: true });
            await fs.promises.writeFile(`${target.file}.part`, res.data);
            await fs.promises.rename(`${target.file}.part`, target.file);
            return target.file;
        })().catch(() => null).finally(() => pending.delete(target.file)));
    }
    return pending.get(target.file);
};

/** Copy every picture of a post. Never throws, so saving a post does not depend on it. */
const keepPictures = (media) => Promise.all([...new Set((Array.isArray(media) ? media : [])
    .flatMap((m) => [m?.preview_url, m?.preview, m?.url])
    .map((link) => pathFor(link)?.url).filter(Boolean))].map(fetchCopy));

module.exports = { fetchCopy, keepPictures, pathFor };
