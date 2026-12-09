/**
 * cleanup_orphan_source_pois.js
 * ─────────────────────────────────────────────────────────────────────
 * One-off: removes POI data left behind by sources deleted before
 * 2026-12-09, when deleting a source only unlinked it and left the POI.
 * Deletes from now on clean up by themselves (sourceController.deleteSource
 * → services/sourcePoiCleanup.js), using the same rule as here:
 *
 *   - a POI socialMedia entry whose sourceId points at a source that no
 *     longer exists is removed;
 *   - a POI left with no socialMedia entries is deleted;
 *   - a POI the system auto-created for a source (createdBy 'system') that
 *     already has no socialMedia left (the old delete emptied it) is deleted;
 *   - entries with no sourceId (added by hand on the POI page) and POIs that
 *     a person created are not touched.
 *
 *   node scripts/cleanup_orphan_source_pois.js --dry-run   # list, change nothing
 *   node scripts/cleanup_orphan_source_pois.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Source = require('../src/models/Source');
const POI = require('../src/models/POI');

const DRY_RUN = process.argv.includes('--dry-run');

(async () => {
    if (!process.env.DB_NAME) throw new Error('DB_NAME is not set in .env');
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });
    console.log(`DB: ${process.env.DB_NAME}${DRY_RUN ? '  (dry run, nothing is written)' : ''}\n`);

    const sources = await Source.find({}, { id: 1 }).lean();
    const live = new Set();
    for (const s of sources) { if (s.id) live.add(String(s.id)); live.add(String(s._id)); }

    const pois = await POI.find({ 'socialMedia.sourceId': { $nin: [null, ''] } });
    let deleted = 0; let unlinked = 0; let kept = 0;
    for (const poi of pois) {
        const all = poi.socialMedia || [];
        if (!all.length) continue; // emptied POIs are handled below
        const dead = all.filter((sm) => sm.sourceId && !live.has(String(sm.sourceId)));
        if (!dead.length) { kept += 1; continue; }
        const keep = all.filter((sm) => !dead.includes(sm));
        const label = `${poi.name || poi.realName || poi._id}  [${dead.map((d) => `${d.platform}:${d.handle}`).join(', ')}]`;
        if (keep.length === 0) {
            deleted += 1;
            console.log(`DELETE POI   ${label}`);
            if (!DRY_RUN) await POI.deleteOne({ _id: poi._id });
        } else {
            unlinked += 1;
            console.log(`UNLINK       ${label}  (keeps ${keep.length} other handle(s))`);
            if (!DRY_RUN) { poi.socialMedia = keep; await poi.save(); }
        }
    }

    // POIs the old delete already emptied: auto-created for a source, no handles left.
    const empties = await POI.find({
        createdBy: 'system',
        $or: [{ socialMedia: { $size: 0 } }, { socialMedia: { $exists: false } }],
    });
    for (const poi of empties) {
        deleted += 1;
        console.log(`DELETE POI   ${poi.name || poi.realName || poi._id}  [no handles left; auto-created for a deleted source]`);
        if (!DRY_RUN) await POI.deleteOne({ _id: poi._id });
    }

    console.log(`\nSources in DB: ${sources.length}`);
    console.log(`POIs ${DRY_RUN ? 'to delete' : 'deleted'}: ${deleted}`);
    console.log(`POIs ${DRY_RUN ? 'to unlink' : 'unlinked'}: ${unlinked}`);
    console.log(`POIs still linked to a live source (untouched): ${kept}`);
    await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
