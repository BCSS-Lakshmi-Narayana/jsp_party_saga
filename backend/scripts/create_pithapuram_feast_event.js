/**
 * create_pithapuram_feast_event.js
 * Creates the event for the Pithapuram New Year feast of 1 Jan 2027:
 * the crowd and food-serving complaints, and the "Annavaram prasadam" banner row.
 *
 *   node scripts/create_pithapuram_feast_event.js            # dry run
 *   node scripts/create_pithapuram_feast_event.js --apply
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Event = require('../src/models/Event');

const kw = (language, list) => list.map((keyword) => ({ keyword, language }));

const EVENT = {
    name: 'Pithapuram New Year feast and Annavaram prasadam banner row',
    description: 'The "Pithapuram MLA gari vindu" feast held for Pawan Kalyan\'s constituency on 1 January 2027 at the RRBHR junior college ground, Pithapuram, run by Kakinada ZP chairperson Dr Burra Divya Suneetha Raj (organisers say 15,000 people; press reports say 10,000). Two issues: complaints of pushing, too few servers and wasted food; and dishes named after Pawan Kalyan films, with a banner reading "Annavaram prasadam" beside non-vegetarian dishes, which YSRCP and Sakshi call an insult to the Annavaram temple. The AP government fact-check account and the temple executive officer have denied that temple prasadam was served. Also covers the earlier feast for about 5,000 people by MLA Bolisetti Srinivas at Chebrolu on 30 December 2026.',
    location: 'Pithapuram, Andhra Pradesh',
    start_date: new Date('2026-12-30T00:00:00+05:30'),
    end_date: new Date('2027-01-15T23:59:59+05:30'),
    platforms: ['x', 'youtube', 'facebook'],
    polling_interval_minutes: 30,
    status: 'active',
    auto_archive: true,
    data_vertical: null,
    created_by: 'script:create_pithapuram_feast_event',
    vertical: 'cg', // this deployment's client vertical (legacy key name)
    keywords: [
        // YouTube searches only the first few, so the strongest come first.
        ...kw('te', ['పిఠాపురం ఎమ్మెల్యే గారి విందు', 'అన్నవరం ప్రసాదం', 'పిఠాపురం విందు']),
        ...kw('en', ['Annavaram prasadam', 'Pithapuram feast', 'Pithapuram New Year Feast']),
        ...kw('te', ['పిఠాపురం ఎమ్మెల్యే విందు', 'పిఠాపురం విందు వివాదం', 'అన్నవరం ప్రసాదం వివాదం', 'అన్నవరం సత్యదేవుని ప్రసాదం',
            'సత్యదేవుని ప్రసాదం', 'పిఠాపురం నియోజకవర్గం కార్యకర్తల ఆత్మీయ సమ్మేళనం', 'విందులో మహాపచారం', 'తోలేటి శిరీష', 'పిఠాపురంలో విందు']),
        ...kw('en', ['Pithapuram MLA feast', 'Pithapuram Food Controversy', 'Pawan Kalyan Feast Controversy', 'Annavaram Prasadam Controversy',
            'Pithapuram MLA gari vindhu', 'Pithapuram MLA gari vindu', 'AnnavaramPrasadam']),
    ],
    analysis: {
        // All words, any order; each is also searched on X. The broad terms the team
        // suggested (Jana Sena Pithapuram, పవన్ కళ్యాణ్ పిఠాపురం, internal dispute)
        // are tied to the feast here, or they would pull in every Pithapuram post.
        match_all: ['పిఠాపురం విందు', 'పిఠాపురం భోజనాలు', 'పిఠాపురం ప్రసాదం', 'పిఠాపురం తోపులాట', 'దివ్య విందు', 'బొలిశెట్టి విందు', 'జనసేన విందు పిఠాపురం',
            'పవన్ విందు పిఠాపురం', 'అన్నవరం మాంసాహార', 'pithapuram vindu', 'pithapuram vindhu', 'pithapuram food', 'pithapuram biryani',
            'pithapuram prasadam', 'annavaram prasadam', 'janasena pithapuram feast', 'bolisetti feast', 'burra divya feast'],
        // The posts the issue grew from: all their replies and quote posts are collected.
        x_threads: ['2138875110534889651', '2138919793130659890', '2139163424928227517', '2139284238289789309', '2139266527484588500',
            '2139296572215316988', '2138886090056728785', '2138940571226165748', '2139106550908354939', '2138908853542769119',
            '2138976052353605716', '2138325234344427818', '2139165051277771157', '2139295630073676184'],
    },
};

const main = async () => {
    console.log(`${EVENT.name}\n${EVENT.keywords.length} keywords, ${EVENT.analysis.match_all.length} all-words rules, ${EVENT.analysis.x_threads.length} X threads`);
    if (!process.argv.includes('--apply')) { console.log('Dry run. Re-run with --apply.'); return; }
    await mongoose.connect(process.env.MONGODB_URI, process.env.DB_NAME ? { dbName: process.env.DB_NAME } : undefined);
    // The team edits the event on the Events page, so an existing one is never overwritten.
    const existing = await Event.findOne({ name: /^Pithapuram New Year feast/, vertical: EVENT.vertical });
    console.log(existing ? `Already there (id ${existing.id}), left as it is.` : `Created (id ${(await Event.create(EVENT)).id})`);
    await mongoose.disconnect();
};

module.exports = { EVENT };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
