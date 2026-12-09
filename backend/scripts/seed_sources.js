#!/usr/bin/env node
/**
 * seed_sources.js
 * ─────────────────────────────────────────────────────────────────────
 * Loads the monitored social-media accounts (the Sources page) into the
 * database named by DB_NAME:
 *
 *   • src/data/sources_list.json: the state's media, government, party and leader accounts.
 *   • with --with-leaders: also every X account of an Andhra Pradesh leader or party in
 *     src/data/state_leader_handles.json that is not already a source, tagged
 *     with the leader's constituency where there is one.
 *
 * Existing sources (same identifier, or same name on the same platform) are
 * left untouched, so re-running is safe. YouTube handles are resolved to a
 * channel id through BluGate when its credentials are set.
 *
 *   npm run seed:sources -- --dry-run          show what would be added
 *   npm run seed:sources                       add sources_list.json
 *   npm run seed:sources -- --with-leaders     also add leaders' X accounts
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const Source = require('../src/models/Source');
const blugateClient = require('../src/services/blugateClient');
const youtubeChannels = require('../src/services/youtubeChannelService');
const SOURCES = require('../src/data/sources_list.json');
const HANDLES = require('../src/data/state_leader_handles.json');
const MLAS = require('../src/data/state_mlas.json');
const { STATE_NAME } = require('../src/config/deployment');
const { buildPoliticalContext } = require('../src/services/politicalContextService');

/**
 * Identity check: which roster entity a handle resolves to as a post AUTHOR —
 * the same lookup the analysis pipeline uses. A political X account that
 * resolves to nothing would have its posts scored as anonymous public opinion.
 */
const resolveIdentity = (s) => {
    if (s.platform !== 'x' && s.platform !== 'instagram') return null;
    const ctx = buildPoliticalContext('identity check', { authorHandle: String(s.identifier).replace(/^@/, '') });
    if (ctx.author_entity_key) return `${ctx.author_entity_key} (${ctx.author_alignment})`;
    // Accounts that are not roster people (troll/meme pages, party wings) are
    // linked to a camp through their `side` in sources_list.json.
    return ctx.author_alignment ? `side registry (${ctx.author_alignment})` : null;
};

/*
 * Same identifier normalisation as the Settings page (sourceController
 * createSource), so a seeded row and one added by hand can never be two rows
 * for the same account: X / Instagram → lowercase handle without "@",
 * Facebook → canonical https://www.facebook.com/<page> URL. YouTube channel
 * ids are case-sensitive and kept as they are.
 */
const normalizeIdentifier = (platform, raw) => {
    const id = String(raw || '').trim();
    if (platform === 'x' || platform === 'instagram') {
        let h = id;
        if (/instagram\.com\/|x\.com\/|twitter\.com\//i.test(h)) {
            try { h = new URL(h.startsWith('http') ? h : `https://${h}`).pathname.split('/').filter(Boolean)[0] || h; } catch (_) { /* keep */ }
        }
        return h.replace(/^@+/, '').toLowerCase();
    }
    if (platform === 'facebook') {
        if (/^\d+$/.test(id)) return `https://www.facebook.com/profile.php?id=${id}`;
        if (/facebook\.com\//i.test(id)) {
            try {
                const first = new URL(id.startsWith('http') ? id : `https://${id}`).pathname.split('/').filter(Boolean)[0];
                if (first) return `https://www.facebook.com/${first}`;
            } catch (_) { /* keep */ }
            return id;
        }
        return `https://www.facebook.com/${id}`;
    }
    return id;
};

/* The Settings page offers these categories; map the list's analysis labels onto them. */
const UI_CATEGORIES = new Set(['political', 'communal', 'trouble_makers', 'defamation', 'narcotics', 'history_sheeters', 'others']);
const uiCategory = (s) => {
    if (UI_CATEGORIES.has(String(s.ui_category || '').toLowerCase())) return s.ui_category.toLowerCase();
    return String(s.category || '').toLowerCase() === 'influencer' ? 'trouble_makers' : 'political';
};

/*
 * Link the source to a Person of Interest record exactly as the Settings page
 * does (sourceController.linkOrCreatePOIFromSource): reuse a POI that already
 * lists this handle, else create one holding only the account's public name,
 * handle, avatar and follower count.
 */
const POI = require('../src/models/POI');
const linkOrCreatePoi = async (src) => {
    const poi = await POI.findOne({ 'socialMedia.handle': src.identifier, 'socialMedia.platform': src.platform });
    if (poi) {
        const sm = poi.socialMedia.find((x) => x.handle === src.identifier && x.platform === src.platform);
        if (sm && !sm.sourceId) {
            sm.sourceId = src.id;
            if (!poi.profileImage && src.profile_image_url) poi.profileImage = src.profile_image_url;
            await poi.save();
        }
        return 'linked';
    }
    await POI.create({
        name: src.display_name,
        realName: src.display_name,
        profileImage: src.profile_image_url || '',
        socialMedia: [{
            platform: src.platform, sourceId: src.id, handle: src.identifier, displayName: src.display_name,
            profileImage: src.profile_image_url || '', followerCount: src.follower_count || '', createdDate: src.joined_date || '',
        }],
        createdBy: 'system',
        status: 'active',
    });
    return 'created';
};
const { CABINET_MINISTERS, PRESIDING_OFFICERS, PARTY_ORG_LEADERS, OPPOSITION_LEADERS, ALLY_MPS, NATIONAL_ALLY_LEADERS, NATIONAL_OPPOSITION_LEADERS } = require('../src/config/politicalData');

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const withLeaders = argv.includes('--with-leaders');

/** X accounts from the verified handle registry, as source rows. */
const leaderSources = () => {
    const byId = new Map();
    for (const l of [...CABINET_MINISTERS, ...PRESIDING_OFFICERS, ...PARTY_ORG_LEADERS, ...OPPOSITION_LEADERS,
        ...ALLY_MPS, ...NATIONAL_ALLY_LEADERS, ...NATIONAL_OPPOSITION_LEADERS]) byId.set(l.id, l);
    const byAc = new Map(MLAS.map((m) => [`ac:${m.key}`, m]));

    const rows = [];
    for (const [key, entries] of Object.entries(HANDLES.people)) {
        const leader = byId.get(key);
        const mla = byAc.get(key);
        const name = leader ? leader.name : mla ? mla.mla : null;
        if (!name) continue;
        const constituency = mla ? mla.constituency : (leader && leader.constituency) || null;
        for (const e of entries) {
            if (e.platform !== 'x') continue;
            rows.push({ platform: 'x', identifier: `@${e.handle}`, display_name: name, category: 'political', constituency, side: leader ? (leader.side === 'ours' ? 'ours' : leader.side === 'ally' ? 'neutral' : 'opposition') : (mla && /^jsp$/i.test(String(mla.party)) ? 'ours' : mla && /^(tdp|bjp)$/i.test(String(mla.party)) ? 'neutral' : 'opposition') });
        }
    }
    for (const [party, entries] of Object.entries(HANDLES.parties)) {
        for (const e of entries) {
            if (e.platform !== 'x') continue;
            rows.push({ platform: 'x', identifier: `@${e.handle}`, display_name: `${party.toUpperCase()} ${STATE_NAME}`, category: 'party', is_party_wide: true, side: party === 'jsp' ? 'ours' : (party === 'tdp' || party === 'bjp') ? 'neutral' : 'opposition' });
        }
    }
    return rows;
};

(async () => {
    // Rows marked "monitor": false (the client's own accounts) stay in the
    // list for voice/side resolution but are not monitored profiles; the
    // client's own leader handles are likewise left out of --with-leaders.
    const listed = SOURCES.filter((s) => s.monitor !== false);
    const skippedOwn = SOURCES.length - listed.length;
    const wanted = [...listed, ...(withLeaders ? leaderSources().filter((s) => s.side !== 'ours') : [])];
    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(process.env.MONGODB_URI, dbName ? { dbName } : undefined);
    console.log(`Database: ${mongoose.connection.name}${dryRun ? '   (DRY-RUN: nothing is written)' : ''}`);

    const canResolveYoutube = blugateClient.hasCredentials('youtube');
    const seen = new Set();
    const counts = { added: 0, existing: 0, duplicate: 0, failed: 0, poiCreated: 0, poiLinked: 0 };
    const unresolved = [];
    const esc = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (skippedOwn) console.log(`(${skippedOwn} of the client's own accounts in sources_list.json are not monitored and are skipped)`);

    for (const s of wanted) {
        const norm = normalizeIdentifier(s.platform, s.identifier);
        const idKey = `${s.platform}:${norm.toLowerCase()}`;
        if (seen.has(idKey)) { counts.duplicate += 1; continue; }
        seen.add(idKey);

        // Match the normalised form and the legacy "@Handle" form seeded earlier.
        const existing = await Source.findOne({
            $or: [
                { platform: s.platform, identifier: new RegExp(`^@?${esc(norm)}$`, 'i') },
                { display_name: s.display_name, platform: s.platform },
            ],
        }).lean();
        if (existing) { counts.existing += 1; continue; }

        let identifier = norm;
        // Channel URLs / @handles → channel id without search.list (quota-safe).
        // If it can't be resolved now, the monitor resolves it on first scan.
        if (!dryRun && s.platform === 'youtube' && canResolveYoutube) {
            try {
                const ch = await youtubeChannels.resolveChannel(identifier);
                if (ch && ch.id) identifier = ch.id;
            } catch (err) {
                console.warn(`  could not resolve YouTube ${s.identifier}: ${err.message}`);
            }
        }

        const identity = resolveIdentity(s);
        if (!identity && s.platform === 'x' && ['political', 'party'].includes(s.category) && s.side && s.side !== 'neutral') {
            unresolved.push(`${s.platform} ${s.identifier} (${s.display_name}, side ${s.side})`);
        }
        if (dryRun) {
            console.log(`  + ${s.platform.padEnd(9)} ${String(identifier).slice(0, 40).padEnd(40)} ${uiCategory(s).padEnd(14)} ${String(s.side || '-').padEnd(10)} ${String(s.priority || 'medium').padEnd(6)} ${String(s.follower_count || '-').padEnd(8)} ${identity || '-'}`);
            counts.added += 1;
            continue;
        }
        try {
            const constituency = s.constituency || null;
            const src = await Source.create({
                platform: s.platform,
                identifier,
                display_name: s.display_name,
                category: uiCategory(s),
                constituency,
                // Settings page rule: statewide unless tied to a seat.
                is_party_wide: s.is_party_wide !== undefined ? !!s.is_party_wide : !constituency,
                priority: ['high', 'medium', 'low'].includes(s.priority) ? s.priority : 'medium',
                follower_count: s.follower_count ? String(s.follower_count) : '',
                joined_date: s.joined_date || '',
                profile_image_url: s.profile_image_url || undefined,
                // The blue badge when known (as the Settings page stores it);
                // otherwise the list's own "identity checked" flag.
                is_verified: s.is_verified_badge !== undefined ? !!s.is_verified_badge : !s.unverified,
                created_by: 'system_seed',
                is_active: true,
            });
            counts.added += 1;
            try {
                const r = await linkOrCreatePoi(src);
                if (r === 'created') counts.poiCreated += 1; else counts.poiLinked += 1;
            } catch (err) {
                console.warn(`  POI link failed for ${s.platform} ${identifier}: ${err.message}`);
            }
        } catch (err) {
            if (err.code === 11000) counts.existing += 1;
            else { counts.failed += 1; console.warn(`  failed ${s.platform} ${s.identifier}: ${err.message}`); }
        }
    }

    if (unresolved.length) {
        console.log(`\n!! ${unresolved.length} political account(s) do not resolve to a roster entity - their posts would count as public opinion:`);
        unresolved.forEach((u) => console.log(`    ${u}`));
        if (!dryRun) console.log('  (written anyway; add the handle to state_leader_handles.json and re-run)');
    } else {
        console.log('\nIdentity check: every political X account resolves to a roster entity.');
    }
    console.log(`\n${dryRun ? 'Would add' : 'Added'}: ${counts.added}   already present: ${counts.existing}   duplicates in input: ${counts.duplicate}   failed: ${counts.failed}`);
    if (!dryRun) console.log(`Person-of-interest records: ${counts.poiCreated} created, ${counts.poiLinked} linked to existing`);
    if (!dryRun && counts.added) console.log('Profile pictures, stats and first posts are filled in by the monitor on its first scan of each source.');
    await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });
