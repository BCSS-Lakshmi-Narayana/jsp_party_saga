#!/usr/bin/env node
/**
 * Bring back missing Facebook pictures: posts saved without media, with a reel's page address as
 * the "picture", or with a link that has expired. Each post is asked for once (one billed call) and
 * its pictures are copied to backend/media-cache, so run this on the SERVER that shows them.
 *
 *   node scripts/repair_facebook_media.js --dry-run        count only
 *   node scripts/repair_facebook_media.js --days 30        posts published in the last 30 days (default)
 *
 * Can be stopped and run again: repaired and already checked posts are skipped.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const mongoose = require('mongoose');
const { fetchPostMedia } = require('../src/services/rapidApiFacebookService');
const { keepPictures, pathFor } = require('../src/utils/mediaCache');

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : fallback; };
const DAYS = arg('days', 30);
const PARALLEL = 3;

/** True when a card can show this media for good, or its links still work and can be copied now. */
const usable = (media) => (media || []).some((m) => {
    const t = pathFor(m.preview_url) || pathFor(m.preview) || pathFor(m.url);
    return t && (!t.expired || fs.existsSync(t.file));
});

const main = async () => {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });
    const db = mongoose.connection;
    const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000);
    const mentions = await db.collection('grievances').find({
        platform: 'facebook', post_date: { $gte: since }, media_checked_at: { $exists: false },
        tweet_id: /^facebook:(post|keyword):/, 'analysis.political_stance': { $ne: 'unrelated' },
    }).project({ tweet_id: 1, 'content.media': 1 }).sort({ post_date: -1 }).toArray();
    const alerts = await db.collection('contents').find({ platform: 'facebook', published_at: { $gte: since }, media_checked_at: { $exists: false } })
        .project({ content_id: 1, media: 1 }).sort({ published_at: -1 }).toArray();
    const all = [
        ...mentions.map((d) => ({ col: 'grievances', field: 'content.media', _id: d._id, id: d.tweet_id.split(':').pop().trim(), media: d.content?.media })),
        ...alerts.map((d) => ({ col: 'contents', field: 'media', _id: d._id, id: d.content_id, media: d.media })),
    ];
    const working = all.filter((d) => usable(d.media));
    const broken = all.filter((d) => !usable(d.media));
    console.log(`Facebook posts of the last ${DAYS} days: ${all.length}. Pictures work: ${working.length}. To repair: ${broken.length} (one call each).`);
    if (process.argv.includes('--dry-run')) return;

    for (const d of working) await keepPictures(d.media);

    const tally = { repaired: 0, 'no picture on Facebook': 0, failed: 0 };
    let stop = null;
    const worker = async () => {
        for (let d = broken.shift(); d && !stop; d = broken.shift()) {
            try {
                const media = await fetchPostMedia(d.id);
                await keepPictures(media);
                await db.collection(d.col).updateOne({ _id: d._id }, { $set: { media_checked_at: new Date(), ...(media.length ? { [d.field]: media } : {}) } });
                tally[media.length ? 'repaired' : 'no picture on Facebook'] += 1;
            } catch (err) {
                const status = err.response?.status;
                if ([401, 403, 429].includes(status) || err.code) stop = stop || `${status || err.code} ${err.message}`;   // the next call would fail too
                // Deleted or private: nothing to bring back.
                else { tally.failed += 1; if (status === 404) await db.collection(d.col).updateOne({ _id: d._id }, { $set: { media_checked_at: new Date() } }); }
            }
            const done = tally.repaired + tally['no picture on Facebook'] + tally.failed;
            if (done && done % 100 === 0) console.log(`  ${done} done, ${broken.length} left ${JSON.stringify(tally)}`);
        }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    console.log(`${stop ? `STOPPED (${stop}), ${broken.length} left. Run again later.` : 'DONE.'} ${JSON.stringify(tally)}`);
};

main().then(() => process.exit(0)).catch((e) => { console.log(`FAILED ${e.message.replace(/\/\/.*@/, '//')}`); process.exit(1); });
