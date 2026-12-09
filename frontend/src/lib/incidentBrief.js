/**
 * incidentBrief — the executive summary of an incident event in the company
 * brief template (companyBriefTemplate.js). Three pages:
 *
 *   Part 1 · Executive brief      situation, six headline indicators, tone and
 *                                 volume by day, key findings
 *   Part 2 · Influencer ecosystem who drives the conversation (ranked by reach,
 *                                 attacking vs defending), and the narratives
 *   Part 3 · Negative content     accounts posting it, what it alleges, the root
 *                                 account's public profile
 *
 * Input: GET /api/events/:id/incident-report → data (the same payload as the
 * full monitoring report), so the summary and the full report always agree.
 */
import { buildCompanyBriefHtml } from './companyBriefTemplate';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const n = (v) => Number(v || 0).toLocaleString('en-IN');
const big = (v) => { const x = Number(v || 0); return x >= 1e5 ? `${(Math.round((x / 1e5) * 10) / 10).toLocaleString('en-IN')} lakh` : n(x); };
const day = (k, long = false) => { const [y, m, d] = String(k || '').slice(0, 10).split('-').map(Number); return y ? `${d} ${(long ? MONTHS_LONG : MONTHS)[m - 1]}${long ? ` ${y}` : ''}` : ''; };
const range = (a, b) => {
  const [ya, ma] = String(a).split('-').map(Number); const [yb, mb] = String(b).split('-').map(Number);
  return ya === yb && ma === mb ? `${Number(String(a).slice(8, 10))} – ${day(b)} ${yb}` : `${day(a)} – ${day(b)} ${yb}`;
};
const ymdIST = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const cut = (s, max) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const STANCE = {
  negative: { label: 'Attacks', colour: '#dc2626' },
  positive: { label: 'Defends', colour: '#16a34a' },
  neutral: { label: 'Neutral', colour: '#94a3b8' },
};
const stanceCell = (tone) => {
  const s = STANCE[tone] || STANCE.neutral;
  return { html: `<b style="color:${s.colour}">${s.label}</b>` };
};

export const buildIncidentBriefHtml = (data, { preparedFor = '', reference = '' } = {}) => {
  const b = data.brief || {};
  const subject = data.meta?.name || 'the subject';
  const period = range(b.period_from, b.period_to);
  const platforms = (data.meta?.platforms || []);
  const source = `public posts and replies on ${platforms.map((p) => p.name).join(' and ')} | Telugu-language online discussion | ${day(b.period_from)} to ${day(b.period_to)} ${String(b.period_to).slice(0, 4)} | every item reviewed by an analyst`;
  const root = b.root || {}; const prof = b.root_profile || {}; const seed = b.seed || {};
  const created = prof.created_at ? new Date(prof.created_at) : null;
  const ageYears = created ? Math.floor((Date.now() - created.getTime()) / (365.25 * 86400000)) : null;
  const perDay = created && prof.posts ? Math.round(prof.posts / Math.max(1, (Date.now() - created.getTime()) / 86400000)) : null;
  const days = [...(data.days || [])].sort((x, y) => String(x.day).localeCompare(String(y.day)));
  const inf = data.influencers || {};
  const infRows = (inf.rows || []).slice(0, 8);
  const defenders = (inf.rows || []).filter((r) => r.tone === 'positive');
  // Neutral side talk is left out: the brief is about who attacks and who defends.
  const narratives = [...(data.narratives || [])].filter((x) => !/^Questions/.test(x.topic)).sort((x, y) => y.n - x.n).slice(0, 6);
  const negAccounts = (data.negative_accounts?.rows || []).slice(0, 8);

  /* ── Part 1 · Executive brief ─────────────────────────────────────── */
  const page1 = {
    source,
    blocks: [
      { type: 'hero', title: 'Executive Brief', subtitle: [subject, 'Incident'], period, periodNote: 'Incident monitoring · baseline' },
      { type: 'about', lead: 'About JSP Political Watch and this report.', text: `JSP Political Watch is a political intelligence platform. This brief covers the public discussion after a video alleging a scam at the ${subject} spread on X on ${day(ymdIST(seed.when || b.period_from), true)}. Every post and reply collected was read and judged by an analyst for its stance toward the foundation.` },
      { type: 'organised', text: 'Part 1 Executive brief (page 1) · Part 2 Influencer ecosystem (page 2) · Part 3 Negative content and the root account (page 3)' },
      { type: 'heading', text: 'The situation in brief' },
      { type: 'para', text: `${seed.account || root.account} posted a video of a mother's complaint captioned “${cut(seed.text, 60)}”, alleging a scam in Mahesh Babu's trust; it reached **${big(seed.views)} views**. Of ${n(b.relevant)} relevant posts and replies, **${n(b.negative)} (${b.negative_pct}%) attack the foundation** and ${n(b.positive)} (${b.positive_pct}%) defend it. The negative side comes almost entirely from one account; the response is a rebuttal — ${n(b.rebuttals)} posts say the video is edited or concerns another hospital. The root account describes itself as a Prabhas fan, and replies frame the episode as a Prabhas–Mahesh Babu fan war rather than a public campaign.` },
      { type: 'heading', text: 'Headline indicators', note: `Incident window · ${period}` },
      { type: 'cards', items: [
        { label: 'Relevant posts and replies', value: n(b.relevant), red: `${n(b.collected)} collected`, grey: platforms.map((p) => `${p.name} ${n(p.n)}`).join(' · ') },
        { label: 'Negative (attack the foundation)', value: n(b.negative), red: `${b.negative_pct}% of relevant`, grey: `${n(b.serious)} serious allegations` },
        { label: 'Defending the foundation', value: n(b.positive), red: `${b.positive_pct}% of relevant`, grey: b.ratio ? `${b.ratio} defending for every attack` : '' },
      ] },
      { type: 'cards', items: [
        { label: 'Root account', value: root.account || '—', red: `${root.view_share}% of negative-post views`, grey: `${n(root.items)} of ${n(b.negative)} negative items` },
        { label: 'Original post reach', value: big(seed.views), red: 'views on X', grey: `${n(seed.engagement)} likes, reposts and replies` },
        { label: 'Peak day', value: day(b.peak?.day), red: `${n(b.peak?.posts)} posts and replies`, grey: `${n(b.last_day?.posts)} on ${day(b.last_day?.day)}` },
      ] },
      { type: 'heading', text: 'Tone and volume by day', note: 'Posts and replies by publication date (IST)' },
      { type: 'table', cols: [{ label: 'Day', w: 22 }, { label: 'Posts and replies', w: 16, r: true }, { label: 'Negative', w: 14, r: true }, { label: 'Neutral', w: 14, r: true }, { label: 'Defending', w: 16, r: true }, { label: '% negative', w: 18, r: true }],
        rows: days.map((d) => [day(d.day, true), n(d.posts), n(d.negative), n(d.neutral), n(d.positive), `${d.neg_pct}%`]) },
      { type: 'heading', text: 'Key findings' },
      { type: 'findings', items: [
        { title: 'One account is the source', text: `${root.account} posted the original video (${big(seed.views)} views) and ${n(Math.max(0, root.items - 1))} follow-ups insisting it is genuine; it holds ${root.view_share}% of the views on negative posts.` },
        { title: 'Allegations are few but serious', text: `${n(b.scam)} posts allege a scam, misuse of funds or tax evasion — ${n(b.serious)} rated serious. The other negatives are insults (${n(b.insults)}) and posts backing the original claim.` },
        { title: 'The response defends the foundation', text: `${n(b.positive)} posts and replies defend it against ${n(b.negative)} that attack it. Most-viewed defences: ${(b.defenders || []).map((d) => `${d.account} (${n(d.views)} views)`).join(', ')}.` },
        { title: 'The video is disputed as misattributed', text: `${n(b.rebuttals)} posts say it is edited or shows another hospital${(b.hospitals || []).length ? ` (${b.hospitals.slice(0, 2).join('; ')})` : ''}; ${n(b.legal)} ask for legal action against the poster.` },
      ] },
    ],
  };

  /* ── Part 2 · Influencer ecosystem ────────────────────────────────── */
  const topScore = infRows[0]?.score || 0;
  const page2 = {
    source,
    kicker: 'Part 2 · Influencer ecosystem', kickerSub: 'Who drives the conversation, and which way.',
    heading: 'Influencer ecosystem', sub: 'Accounts ranked by reach. Engagement score = likes + 2×comments + 3×shares + views/10.',
    blocks: [
      { type: 'cards', items: [
        { label: 'Accounts posting', value: n(inf.public_accounts), grey: 'posts on the incident' },
        { label: 'Top engagement score', value: n(topScore), red: infRows[0]?.name || '', grey: `${pct(topScore, (inf.rows || []).reduce((s, r) => s + r.score, 0))}% of the top-15 total` },
        { label: 'Defending in the top 8', value: `${infRows.filter((r) => r.tone === 'positive').length} of ${infRows.length}`, red: `${infRows.filter((r) => r.tone === 'negative').length} attacking`, grey: `${n(defenders.length)} defending accounts in the top 15` },
      ] },
      { type: 'heading', text: 'Top 8 accounts by reach', note: 'Red attacks the foundation · green defends · grey neutral' },
      { type: 'bars', items: infRows.map((r) => ({ label: r.name, value: r.score, text: n(r.score), color: (STANCE[r.tone] || STANCE.neutral).colour })) },
      { type: 'table', cols: [{ label: 'Account', w: 19 }, { label: 'Stance', w: 9 }, { label: 'Posts', w: 6, r: true }, { label: 'Views', w: 10, r: true }, { label: 'Score', w: 8, r: true }, { label: 'Most-reached post', w: 48 }],
        rows: infRows.map((r) => [r.name, stanceCell(r.tone), n(r.posts), n(r.views), n(r.score), cut(r.example?.text, 66)]),
        foot: `Ranking reflects measurable reach, not intent. ${n(inf.likes)} likes · ${n(inf.shares)} shares · ${n(inf.comments)} comments across all posts.` },
      { type: 'heading', text: 'Narratives', note: `Share of ${n(b.relevant)} relevant posts and replies` },
      { type: 'table', cols: [{ label: 'Narrative', w: 34 }, { label: 'Posts', w: 7, r: true }, { label: 'Share', w: 8, r: true }, { label: 'Most-reached example', w: 51 }],
        rows: narratives.map((x) => [x.topic, n(x.n), `${x.pct}%`, x.examples?.[0] ? `${x.examples[0].account}: ${cut(x.examples[0].text, 50)}` : '—']) },
    ],
  };

  /* ── Part 3 · Negative content and the root account ───────────────── */
  const page3 = {
    source,
    kicker: 'Part 3 · Negative content', kickerSub: 'Every post and reply attacking the foundation.',
    heading: 'Negative content and the root account', sub: 'Who posts it, what it alleges, and the public profile of the account behind it.',
    blocks: [
      { type: 'heading', text: 'Accounts posting negative content', note: `Most-viewed first · ${negAccounts.length} of ${n(b.negative_accounts_total)}` },
      { type: 'table', cols: [{ label: 'Account', w: 21 }, { label: 'Negative items', w: 11, r: true }, { label: 'Views', w: 12, r: true }, { label: 'What they post', w: 56 }],
        rows: negAccounts.map((a) => [a.account, n(a.items), n(a.views), cut(a.claims, 165)]),
        foot: `Views are counted for posts; replies have none. ${root.account} accounts for ${root.view_share}% of negative-post views.` },
      { type: 'heading', text: 'What the negative posts allege' },
      { type: 'table', cols: [{ label: 'Allegation', w: 27 }, { label: 'Items', w: 9, r: true }, { label: 'Serious', w: 9, r: true }, { label: 'Most-reached example', w: 55 }],
        rows: (b.allegations || []).map((x) => [x.label, n(x.n), n(x.serious), x.example ? `${x.example.account}: ${cut(x.example.text, 105)}` : '—']) },
      { type: 'heading', text: `Root account: ${prof.handle || root.account}`, note: 'Public profile at collection' },
      { type: 'kv', rows: [
        ['Account age', created ? `Created ${MONTHS_LONG[created.getUTCMonth()]} ${created.getUTCFullYear()} — about ${ageYears} years old` : '—'],
        ['Followers / following', `${n(prof.followers)} / ${n(prof.following)}`],
        ['Activity', `${n(prof.posts)} posts in all (about ${n(perDay)} a day) · ${n(prof.likes_given)} likes given`],
        ['Bio · location', `“${prof.bio || '—'}” · ${prof.location || '—'}`],
        ['Verified', prof.verified ? 'Yes' : 'No'],
        ['Reading', `A long-running, very active personal fan account — not a new or throwaway account. Its reach on this post (${big(seed.views)} views from ${n(prof.followers)} followers) came from the fan war amplifying it from both sides.`],
      ] },
    ],
  };

  return buildCompanyBriefHtml({ title: `${subject} — Executive Brief`, preparedFor, reference, pages: [page1, page2, page3] });
};

/** Page header and footer text for the PDF renderer. */
export const incidentBriefChrome = (data) => ({
  headerLeft: `${data.meta?.name || 'Incident'} · Incident Brief`,
  headerRight: `Confidential · JSP-${String(data.brief?.period_to || '').replace(/-/g, '').slice(2)}-${String(data.meta?.name || 'X').split(/\s+/).map((w) => w[0]).join('').toUpperCase()}`,
  footerLeft: `Prepared by JSP Political Watch · ${day(ymdIST(new Date().toISOString()), true)}`,
});
