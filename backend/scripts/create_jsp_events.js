/**
 * create_jsp_events.js
 * ─────────────────────────────────────────────────────────────────────
 * Creates (or updates) the two issue events most talked about around Pawan
 * Kalyan and the Jana Sena Party in early December 2026 (picked from the
 * reviewed posts and confirmed in the news on 10 Dec 2026):
 *
 *   1. the Dharani Krishna – Kota Rukmini jobs-scam allegation
 *   2. the "Vizag hills levelled" campaign against PK as Environment minister
 *
 * Collection only (events are not analysed): they collect from
 * X / YouTube / Facebook what was posted since the event started, plus the
 * replies of the most-replied X posts, in the client's own vertical.
 *
 * Keywords are matched as plain substrings, so a joined hashtag form
 * ("DharaniKrishna") also catches "#dharanikrishna". Strongest first: YouTube
 * searches only the first EVENT_YT_MAX_KEYWORDS of them.
 *
 *   node scripts/create_jsp_events.js            # dry run: prints both events, writes nothing
 *   node scripts/create_jsp_events.js --apply    # create them (or update them if they exist), active
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Event = require('../src/models/Event');

const ist = (d) => new Date(`${d}T00:00:00+05:30`);
const istEnd = (d) => new Date(`${d}T23:59:59+05:30`);
const kw = (list) => list.map(([keyword, language]) => ({ keyword, language }));

const JOBS = {
    name: 'Jana Sena jobs-scam allegation — Dharani Krishna / Kota Rukmini',
    description: 'Allegation that ₹7 crore was taken from job seekers through a consultancy linked to Jana Sena leader Kota Rukmini (called "Pawan\'s PA" by critics); Dharani Krishna\'s complaint, her mother\'s High Court plea, the YSRCP demand for a CBI probe and NHRC complaint, Rukmini\'s denial, and the trolling of Dharani Krishna. Peak 6–10 Dec 2026.',
    location: 'Andhra Pradesh',
    start_date: ist('2026-12-01'),
    end_date: istEnd('2026-12-31'),
    keywords: kw([
        ['Dharani Krishna', 'en'], ['Kota Rukmini', 'en'], ['ధరణి కృష్ణ', 'te'], ['కోట రుక్మిణి', 'te'],
        ['DharaniKrishna', 'en'], ['KotaRukmini', 'en'], ['Rukmini Kota', 'en'], ['RukminiKota', 'en'],
        ['ధరణికృష్ణ', 'te'], ['ధరణీకృష్ణ', 'te'], ['రుక్మిణి కోట', 'te'],
        ['JanasenaJobScam', 'en'], ['Jana Sena job scam', 'en'], ['Janasena job scam', 'en'],
        // From the collected posts, 10 Dec: the High Court advocate's interviews, and the Telugu "7 crore job scam" phrasing.
        ['Advocate Rajini', 'en'], ['AdvocateRajini', 'en'], ['7 కోట్ల జాబ్', 'te'],
    ]),
    analysis: {
        // All words, any order; also searched on X.
        match_all: ['rukmini scam', 'rukmini pawan', 'dharani pawan', 'jana sena jobs scam', 'రుక్మిణి స్కాం', 'ధరణి పవన్'],
    },
};

const HILLS = {
    name: 'Vizag hills levelling — Pawan Kalyan as Environment minister',
    description: 'Social-media campaign (#SaveVizag, #VizagDestruction, #SeizeTheLiarPK) that hills around Visakhapatnam are being levelled for real estate and data centres (the 601-acre Adani deal), attacking Pawan Kalyan as Environment & Forests minister for his silence after his protests over Rushikonda. Active since 30 Nov 2026.',
    location: 'Visakhapatnam, Andhra Pradesh',
    start_date: ist('2026-11-28'),
    end_date: istEnd('2026-12-31'),
    keywords: kw([
        ['SaveVizag', 'en'], ['కొండలకు గుండు', 'te'], ['VizagDestruction', 'en'], ['Vizag hills', 'en'],
        ['కొండలకి గుండు', 'te'], ['విశాఖ కొండల', 'te'], ['వైజాగ్ కొండల', 'te'], ['Visakhapatnam hills', 'en'],
        ['SeizeTheLiarPK', 'en'], ['AdaniDataCenter', 'en'], ['VizagHills', 'en'],
    ]),
    analysis: {
        // All words, any order; also searched on X.
        match_all: ['vizag hills', 'visakha hills', 'rushikonda pawan', 'data center pawan', 'data centre pawan', 'రుషికొండ పవన్', 'కొండల గుండు'],
    },
};

const COMMON = {
    platforms: ['x', 'youtube', 'facebook'],
    polling_interval_minutes: 15,
    status: 'active',
    auto_archive: true,
    data_vertical: null,          // the client's own vertical: existing posts on the issue join the event too
    created_by: 'script:create_jsp_events',
    vertical: 'cg',               // this deployment's client vertical (legacy key name)
};
const EVENTS = [JOBS, HILLS].map((e) => ({ ...COMMON, ...e }));

const main = async () => {
    const day = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    for (const e of EVENTS) {
        console.log(`\nEvent: ${e.name}`);
        console.log(`  ${day(e.start_date)} → ${day(e.end_date)} (IST) · ${e.platforms.join(', ')} · every ${e.polling_interval_minutes} min · collection only`);
        console.log(`  ${e.keywords.length} keywords: ${e.keywords.map((k) => k.keyword).join(' | ')}`);
        console.log(`  ${e.analysis.match_all.length} all-words rules: ${e.analysis.match_all.join(' | ')}`);
    }
    if (!process.argv.includes('--apply')) {
        console.log('\nDry run — nothing written. Re-run with --apply to create them.');
        return;
    }
    const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(uri, dbName ? { dbName } : undefined);
    for (const e of EVENTS) {
        const existing = await Event.findOne({ name: e.name, vertical: e.vertical });
        if (existing) {
            Object.assign(existing, e);
            await existing.save();
            console.log(`Updated "${e.name}" (id ${existing.id}).`);
        } else {
            const created = await Event.create(e);
            console.log(`Created "${e.name}" (id ${created.id}).`);
        }
    }
    console.log('\nThe running backend scans them within a few minutes.');
    await mongoose.disconnect();
};

module.exports = { EVENTS };

if (require.main === module) {
    main().catch(async (err) => {
        console.error('[create-jsp-events] failed:', err.message);
        await mongoose.disconnect().catch(() => {});
        process.exit(1);
    });
}
