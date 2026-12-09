/**
 * create_incident_event.js
 * ─────────────────────────────────────────────────────────────────────
 * Creates (or updates) the incident event "Mahesh Babu Foundation — negative
 * posts & comments": an event about someone other than the client, so
 *
 *   - the EVENT is in the Chhattisgarh vertical, so it appears on the normal
 *     Events page and is run from there;
 *   - its posts, comments and analyses are stored in the 'ext' vertical
 *     (data_vertical), which no account sees, so none of it reaches the
 *     Chhattisgarh feeds, counts or dashboards;
 *   - every post and comment is analysed for sentiment towards the subject
 *     (analysis.mode 'incident', see eventIncidentAnalysisService).
 *
 * Keywords: how people actually write about it — English, Telugu, romanised
 * Telugu ("bob gaadi trust lo intha scam") and hashtags. Matching is a plain
 * substring match, so the analysis then drops posts that are not really about
 * the foundation.
 *
 *   node scripts/create_incident_event.js            # dry run: prints the event, writes nothing
 *   node scripts/create_incident_event.js --apply    # create it (or update it if it exists), active
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Event = require('../src/models/Event');

const NAME = 'Mahesh Babu Foundation — negative posts & comments';

// From live searches on 10 Nov 2026 (X, Facebook, YouTube) and the 36 replies to
// the post that started it. Most of the talk is romanised Telugu in replies
// ("MB foundation", "MB trust", "Mahesh Babu trust"); hashtags are almost never
// used. Strongest first: the YouTube budget (EVENT_YT_MAX_KEYWORDS) searches
// only the first few. Dropped for returning nothing relevant: Pure Little
// Hearts, Mahesh Babu charity / fraud, Rainbow children hospital, మహేష్ బాబు హార్ట్.
const KEYWORDS = [
    ['MB Foundation', 'en'], ['Mahesh Babu trust', 'en'], ['Mahesh Babu Foundation', 'en'],
    ['మహేష్ బాబు ట్రస్ట్', 'te'],
    ['MBfoundationorg', 'en'],          // the foundation's X handle: people tag it to complain or defend
    ['babu trust', 'all'], ['MB trust', 'en'], ['gaadi trust', 'all'],   // "bob gaadi trust lo intha scam haa"
    ['MaheshBabuFoundation', 'en'],   // not "Mahesh foundation": that is also a Belagavi charity
    ['Mahesh Babu heart surgery', 'en'], ['Mahesh Babu scam', 'en'],
    ['మహేష్ బాబు ఫౌండేషన్', 'te'], ['మహేష్ ఫౌండేషన్', 'te'], ['మహేష్ ట్రస్ట్', 'te'],
    ['MB ఫౌండేషన్', 'te'], ['ఎంబీ ఫౌండేషన్', 'te'],
    ['#MBFoundation', 'all'], ['#MaheshBabuFoundation', 'all'],
    ['महेश बाबू फाउंडेशन', 'hi'],
];

const EVENT = {
    name: NAME,
    description: 'Negative posts and comments about the Mahesh Babu Foundation after a mother\'s allegations video spread on 8–9 Nov 2026 (manager\'s request). Not about the Chhattisgarh client: content is kept in the external-incidents dataset.',
    location: 'Andhra Pradesh (online)',
    start_date: new Date('2026-11-05T00:00:00+05:30'),
    end_date: new Date('2026-12-09T23:59:59+05:30'),
    platforms: ['x', 'youtube', 'facebook'],
    polling_interval_minutes: 10,
    status: 'active',
    auto_archive: false,
    keywords: KEYWORDS.map(([keyword, language]) => ({ keyword, language })),
    data_vertical: 'ext',
    analysis: {
        mode: 'incident',
        subject: 'the Mahesh Babu Foundation (actor Mahesh Babu\'s charity) and its children\'s heart-surgery programme',
        context: 'The foundation (X handle @MBfoundationorg, people call it "MB foundation" or "MB trust") funds heart surgeries for children from poor families with Rainbow Children\'s Hospital in Hyderabad. On 8-9 Nov 2026 a video of a mother alleging mistreatment spread with posts calling the trust a scam ("bob gaadi trust lo intha scam haa"). Defenders reply that the video is from Andhra Hospitals (Vijayawada), not the foundation, and that its text was edited to blame Mahesh Babu; much of it is a fan war (Prabhas vs Mahesh fans). Saying the allegation is fake, or that it was another hospital, defends the foundation (supportive). Abusing the trolls who posted it is also supportive of the foundation.',
        // The post that started it: every reply in its thread and every quote tweet is collected.
        x_threads: ['2119496558341496846'],
        // All words, any order, e.g. "TRUST MUSUGU LO MAHESH BABU GADU CHESE SCAM",
        // "Adhi mahesh babu dhi kaadhu andhra hospital valla scam". Also searched on X.
        // (not "mahesh babu fake": it pulled in ~25 film fan-war posts on 10 Nov)
        match_all: ['mahesh babu scam', 'mahesh babu hospital', 'mahesh babu heart', 'mahesh babu operation', 'mahesh babu trust',
            'mahesh babu charity', 'mahesh babu foundation'],
        categories: ['scam / misuse of funds', 'treatment / negligence', 'help denied', 'publicity stunt', 'abuse / insult', 'other'],
        // Real lines from this incident (10 Nov 2026). Most replies are ANGRY but DEFEND the
        // foundation — anger at the person who attacked it is supportive, not negative.
        examples: [
            '"Odiyamma bob gaadi trust lo intha scam haa 🙄🙄" → about true, negative, category "scam / misuse of funds", severity medium, evidence "trust lo intha scam haa", summary "Mocks the foundation as a scam"',
            'reply to the post "Odiyamma bob gaadi trust lo intha scam haa": "Siggu ledhu thu…operations meedha edit chesi mari trolls…intha low life" → about true, supportive, evidence "operations meedha edit chesi mari trolls", summary "Condemns the poster for editing the video to troll the foundation\'s surgeries"',
            'reply to the post "Odiyamma bob gaadi trust lo intha scam haa": "Andhra hospital mb di kaadhu 🙄 rainbow hospital sambandamleni matter" → about true, supportive, evidence "Andhra hospital mb di kaadhu", summary "Says the hospital in the video is not the foundation\'s"',
            'reply: "Mb di kaadhu but operations antha akade cheyistadu insurance scam la undi anthe double rate cheppi sagam icchi" → about true, negative, category "scam / misuse of funds", severity high, evidence "insurance scam la undi anthe double rate cheppi sagam icchi", summary "Alleges an insurance scam: double rates quoted, only half paid"',
            '"MB foundation contact number evaraina share cheyandi, maa babu ki surgery kavali" → about true, neutral, evidence "", summary "Asks for the foundation\'s contact for a child\'s surgery"',
        ],
    },
    created_by: 'script:create_incident_event',
    vertical: 'cg',
};

const main = async () => {
    console.log(`Event: ${EVENT.name}`);
    const ist = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    console.log(`  ${ist(EVENT.start_date)} → ${ist(EVENT.end_date)} (IST) · ${EVENT.platforms.join(', ')} · every ${EVENT.polling_interval_minutes} min`);
    console.log(`  posts/comments stored in: ${EVENT.data_vertical} · analysis: ${EVENT.analysis.mode} (${EVENT.analysis.categories.length} categories)`);
    console.log(`  ${KEYWORDS.length} keywords: ${KEYWORDS.map(([k]) => k).join(' | ')}`);
    console.log(`  ${EVENT.analysis.match_all.length} all-words rules: ${EVENT.analysis.match_all.join(' | ')}`);
    if (!process.argv.includes('--apply')) {
        console.log('\nDry run — nothing written. Re-run with --apply to create it.');
        return;
    }
    const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
    const dbName = process.env.DB_NAME ? String(process.env.DB_NAME).trim() : undefined;
    await mongoose.connect(uri, dbName ? { dbName } : undefined);
    const existing = await Event.findOne({ name: NAME, vertical: 'cg' });
    if (existing) {
        Object.assign(existing, EVENT);
        await existing.save();
        console.log(`\nUpdated the existing event (id ${existing.id}).`);
    } else {
        const created = await Event.create(EVENT);
        console.log(`\nCreated (id ${created.id}). The server's monitoring loop scans it within a few minutes and analyses what it collects.`);
    }
    await mongoose.disconnect();
};

// Exported so the analysis can be tested against this exact event definition.
module.exports = { EVENT, KEYWORDS };

if (require.main === module) {
    main().catch(async (err) => {
        console.error('[create-incident-event] failed:', err.message);
        await mongoose.disconnect().catch(() => {});
        process.exit(1);
    });
}
