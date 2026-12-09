/**
 * Removes a monitored source's footprint from Person-of-Interest records.
 *
 * Adding a source creates (or links) a POI whose socialMedia entry points back
 * at it (createSource → linkOrCreatePOIFromSource, scripts/seed_sources.js).
 * Deleting the source used to unlink only the entry with a matching sourceId,
 * leaving the POI behind: an empty profile for a handle nobody monitors.
 *
 * Rule, per POI:
 *   - drop every socialMedia entry for this source: matching sourceId, or the
 *     same platform + handle (entries linked before sourceId was stamped);
 *   - if nothing is left, delete the POI: it existed only for this handle;
 *   - if other handles remain (the person's Facebook as well as X, say), keep
 *     the POI: it still describes accounts that are monitored.
 */
const POI = require('../models/POI');

const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bareHandle = (h) => String(h || '').trim().replace(/^@/, '').toLowerCase();

const entryBelongs = (sm, ids, platform, handle) => {
    if (sm.sourceId && ids.includes(String(sm.sourceId))) return true;
    return !!handle && sm.platform === platform && bareHandle(sm.handle) === handle;
};

/**
 * @param {{id?: string, _id?: any, platform: string, identifier: string}} source
 * @param {{dryRun?: boolean}} [opts]
 * @returns {Promise<{unlinked: number, deleted: number, names: string[]}>}
 */
const removeSourceFromPois = async (source, { dryRun = false } = {}) => {
    const ids = [source.id, source._id && String(source._id)].filter(Boolean).map(String);
    const handle = bareHandle(source.identifier);
    const or = [{ 'socialMedia.sourceId': { $in: ids } }];
    if (handle) {
        or.push({
            socialMedia: {
                $elemMatch: {
                    platform: source.platform,
                    handle: { $regex: `^@?${escapeRx(handle)}$`, $options: 'i' },
                },
            },
        });
    }

    const pois = await POI.find({ $or: or });
    const out = { unlinked: 0, deleted: 0, names: [] };
    for (const poi of pois) {
        const keep = (poi.socialMedia || []).filter((sm) => !entryBelongs(sm, ids, source.platform, handle));
        if (keep.length === (poi.socialMedia || []).length) continue;
        out.names.push(poi.name || poi.realName || String(poi._id));
        if (keep.length === 0) {
            out.deleted += 1;
            if (!dryRun) await POI.deleteOne({ _id: poi._id });
        } else {
            out.unlinked += 1;
            if (!dryRun) {
                poi.socialMedia = keep;
                await poi.save();
            }
        }
    }
    return out;
};

module.exports = { removeSourceFromPois };
