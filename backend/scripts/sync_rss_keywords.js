#!/usr/bin/env node
/**
 * sync_rss_keywords.js
 * ─────────────────────────────────────────────────────────────────────
 * Adds to the `rsskeywords` collection every term in src/data/rss_keywords.json
 * that the DB does not have yet. The Keywords modal seeds that JSON only once,
 * into an empty collection (newsController.getRssKeywords), so terms added to
 * the JSON later never reach the engine without this.
 *
 * Add-only: nothing is deleted, and a keyword someone switched off in the UI
 * stays off. Same document shape the modal writes.
 *
 *   node scripts/sync_rss_keywords.js            dry run: list what would be added
 *   node scripts/sync_rss_keywords.js --apply    write
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const APPLY = process.argv.includes('--apply');
const VERTICAL = 'cg'; // all JSP data lives in vertical 'cg'

const languageOf = (kw) => {
    if (/[ఀ-౿]/.test(kw)) return 'te';
    if (/[ऀ-ॿ]/.test(kw)) return 'hi';
    return 'en';
};

(async () => {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME });
    const col = mongoose.connection.db.collection('rsskeywords');

    const wanted = [...new Set(require('../src/data/rss_keywords.json').keywords
        .map((k) => String(k).toLowerCase().trim()).filter(Boolean))];
    const have = new Set((await col.find({}, { projection: { keyword: 1 } }).toArray())
        .map((d) => String(d.keyword).toLowerCase().trim()));

    const missing = wanted.filter((k) => !have.has(k));
    console.log(`${APPLY ? '' : '[DRY RUN] '}rss_keywords.json ${wanted.length} terms, DB ${have.size}, to add ${missing.length}`);
    for (const k of missing) console.log(`  ADD ${languageOf(k)} ${k}`);

    if (APPLY && missing.length) {
        const now = new Date();
        await col.insertMany(missing.map((keyword, i) => ({
            keyword,
            language: languageOf(keyword),
            is_active: true,
            created_at: new Date(now.getTime() + i),
            vertical: VERTICAL,
        })));
        console.log(`Added ${missing.length}. The RSS engine reads them on its next cycle.`);
    } else if (!APPLY) {
        console.log('Nothing written. Re-run with --apply.');
    }
    await mongoose.disconnect();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
