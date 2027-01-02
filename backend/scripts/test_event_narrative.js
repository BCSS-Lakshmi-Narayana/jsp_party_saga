/**
 * node scripts/test_event_narrative.js : the event Narrative Brief follows its posts. No database, no model, no network.
 * Builds an invented event, adds posts one by one and checks that the figures, cards, dates and warnings move with them.
 */
const { compose } = require('../src/services/eventNarrativeService');
const { buildEventNarrativeHtml } = require('../src/utils/eventNarrativeHtml');

let pass = 0; let fail = 0;
const check = (name, ok, got = '') => { if (ok) pass += 1; else { fail += 1; console.log('FAIL', name, got); } };
const ID = 'test-event'; let n = 0;
const POS = ['The new bridge at Kotturu helps farmers reach the market', 'Kotturu bridge opened on time and farmers thank the party', 'Farmers near Kotturu praise the bridge work', 'Bridge at Kotturu saves farmers an hour', 'Villagers celebrate the Kotturu bridge opening', 'Lorries now cross the Kotturu bridge safely'];
const NEG = ['School buses stop at the broken Madhura road every morning', 'Madhura road potholes hurt school children', 'Nobody repairs the Madhura road near the school', 'Parents protest the broken Madhura road', 'Broken Madhura road delays ambulances', 'Madhura road contractor left the work half done'];
const row = (text, stance, o = {}) => {
    n += 1; const id = o.id || `p${n}`;
    return { post: { id, platform: 'x', content_url: `https://x.com/a/status/${n}`, content_id: String(n), author: o.author || `Person ${n}`, author_handle: o.handle || `person${n}`, text, published_at: o.at || '2026-05-01T06:00:00Z', engagement: { likes: o.likes || 1, views: o.views || 10 }, ...(o.unread ? {} : { manual_review: { reviewer: 't' } }), ...(o.subject ? { event_subjects: { [ID]: o.subject } } : {}) },
        analysis: [id, { explanation: text, llm_analysis: { political_stance: stance, political_reasoning: text, campaign_topic: 'Elections & Politics' } }] };
};
const rowsOf = (list) => ({ posts: list.map((r) => r.post), analyses: new Map(list.map((r) => r.analysis)), replies: [], news: [] });
const base = [...POS.map((t) => row(t, 'pro_target', { subject: 'bridge' })), ...NEG.map((t) => row(t, 'anti_target', { subject: 'road', at: '2026-05-02T06:00:00Z' }))];
const event = {
    id: ID, name: 'Kotturu works', keywords: [], start_date: '2026-04-30T00:00:00Z',
    narrative: {
        reviewed_at: '2026-05-02T12:00:00Z', title: 'Kotturu works', verdict: 'People complain about the road ({road:neg}), {road:neg.items} times.',
        subjects: [{ key: 'bridge', title: 'The bridge', short: 'the bridge', about: 'The bridge.', pos: { message: 'The bridge is open', how: 'Show it.' } }, { key: 'road', title: 'The school road', short: 'the school road', about: '{road:neg.copies} posts carry one text.', neg: { turn: 'The road is repaired', reply: 'Give a date.', avoid: 'Do not blame rain.' } }],
        findings: [{ title: 'Day', text: '2 May had {day:2026-05-02}.' }, { title: 'Support leads', when: ['total.support_views', '>', 'total.critic_views'], text: 'x' }, { title: 'Criticism leads', when: ['total.critic_views', '>=', 'total.support_views'], text: 'y' }],
        timeline: [{ when: '1 May', text: 'Bridge opens.' }], actions: [{ who: 'Office', what: 'Repair', when: '5 May', due: '2026-05-05', code: '{road:neg}' }],
    },
};
const NOW = new Date('2026-05-03T06:00:00Z');
const a = compose(event, rowsOf(base), NOW);
check('counts', a.totals.supporting === 6 && a.totals.criticising === 6, JSON.stringify(a.totals));
check('figure in the verdict', a.verdict === 'People complain about the road (N1), 6 times.', a.verdict);
check('day figure', a.findings[0].text === '2 May had 0 items for and 6 against.', a.findings[0].text);
check('nothing new yet', a.since === null && a.review.unchecked === 0 && !a.review.draft);
check('deadline ahead', a.actions[0].passed === false);

// New, unreviewed posts arrive
const late = { at: '2026-05-04T06:00:00Z', unread: true };
const more = [...base, row('Madhura road near the school is broken again', 'anti_target', { ...late, views: 900 }), row('Broken Madhura road, school buses stuck', 'anti_target', late), row('Farmers say the Kotturu bridge is a gift', 'pro_target', late), row('Cricket score of the day is 240', 'neutral', late)];
const b = compose(event, rowsOf(more), new Date('2026-05-06T06:00:00Z'));
check('counts follow', b.totals.supporting === 7 && b.totals.criticising === 8);
check('verdict follows', /8 times/.test(b.verdict), b.verdict);
check('new critical posts on the road card', b.negative.find((i) => i.key === 'road')?.items === 8, JSON.stringify(b.negative.map((i) => [i.key, i.items])));
check('new support on the bridge card', b.positive.find((i) => i.key === 'bridge')?.items === 7);
check('new since the reading', b.since?.n === 4 && b.since.pos === 1 && b.since.neg === 2 && b.since.neutral === 1, JSON.stringify(b.since));
check('what grew', b.since.grew[0].short === 'the school road' && b.since.grew[0].n === 2);
check('most seen new post first', /broken again/.test(b.since.posts[0].text) && b.since.posts[0].read === false);
check('cards and loose items add up to the totals', b.positive.reduce((s, i) => s + i.items, 0) + b.loose.pos === b.totals.supporting && b.negative.reduce((s, i) => s + i.items, 0) + b.loose.neg === b.totals.criticising);
const odd = compose(event, rowsOf([...base, row('An odd complaint on something else', 'anti_target', { subject: 'bridge' })]), NOW);
check('an item on no card is stated', odd.loose.neg === 1 && /1 more fits no card/.test(buildEventNarrativeHtml(odd)), odd.loose.neg);
check('unreviewed counted', b.review.unchecked === 4 && b.review.draft === true);
check('deadline passed', b.actions[0].passed === true);
check('standing line', /7 items support .* 8 criticise/.test(b.standing) && /latest day, 4 May/.test(b.standing), b.standing);
check('sentence kept only while true', b.findings.some((f) => f.title === 'Criticism leads') && !b.findings.some((f) => f.title === 'Support leads'));
const flip = compose(event, rowsOf([...base, row('Kotturu bridge video', 'pro_target', { subject: 'bridge', views: 90000 })]), NOW);
check('sentence changes when it stops being true', flip.findings.some((f) => f.title === 'Support leads') && !flip.findings.some((f) => f.title === 'Criticism leads'));
const html = buildEventNarrativeHtml(b);
check('pages show the draft mark, the new posts and the passed date', /DRAFT · 4 ITEMS/.test(html) && /New since this was written: 4 items/.test(html) && /date passed/.test(html));
check('no empty figures on the pages', !/undefined|NaN|\{[\w-]+:|\[object/.test(html.replace(/<style>[\s\S]*?<\/style>/, '')));

const wait = rowsOf(base); wait.posts.push({ ...row('No label yet', null, late).post });
check('a post without a label is stated and not counted', (() => { const w = compose(event, wait, NOW); return w.totals.supporting + w.totals.criticising === 12 && /1 more has no label yet and is not counted/.test(buildEventNarrativeHtml(w)); })());

// A post removed, a label corrected
const fixed = more.filter((r) => r !== more[12]).map((r) => (r === more[13] ? { ...r, analysis: [r.post.id, { explanation: 'x', llm_analysis: { political_stance: 'neutral', political_reasoning: 'x' } }] } : r));
const c = compose(event, rowsOf(fixed), NOW);
check('removed post and corrected label leave the count', c.totals.criticising === 6, c.totals.criticising);

// Another event, without any reading
const other = compose({ id: 'other', name: 'Another topic', keywords: [] }, rowsOf([...base, ...more.slice(12)].map((r, i) => ({ ...r, post: { ...r.post, id: `o${i}`, event_subjects: undefined }, analysis: [`o${i}`, r.analysis[1]] }))), NOW);
const otherHtml = buildEventNarrativeHtml(other);
check('event without a reading builds from its posts', other.positive.length > 0 && other.negative.length > 0 && other.findings.length > 0 && other.since === null);
check('nothing of another event in it', !/Pithapuram|Annavaram|prasadam|Burra|Bolisetti|Kotturu works/i.test(otherHtml.replace(/<style>[\s\S]*?<\/style>/, '').replace(/src="data:[^"]*"/g, '')));
let msg = ''; try { compose({ id: 'e', name: 'Empty', keywords: [] }, rowsOf(base.slice(0, 2)), NOW); } catch (e) { msg = `${e.status} ${e.message}`; }
check('too few posts gives a clear message', /^400 .*too few/.test(msg), msg);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
