/**
 * eventIncidentMonitoringReport — an incident event as the public discussion
 * monitoring report (the same template as the leader reports,
 * frontend/src/lib/monitoringReport.js → buildMonitoringReportHtml).
 *
 * GET /api/events/:id/incident-report returns the payload that builder takes.
 * Built from the event's posts and replies and their verdicts
 * (EventItemAnalysis; hand-reviewed ones carry model 'manual-review').
 * "Relevant" = judged to be about the event's subject; tone is towards it:
 * positive = defends / supports it, negative = attacks it.
 */
const Content = require('../models/Content');
const Comment = require('../models/Comment');
const EventItemAnalysis = require('../models/EventItemAnalysis');
const { inEventData } = require('./eventIncidentAnalysisService');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const IST = 5.5 * 3600 * 1000;
const dayIST = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);
const dayLong = (k) => { const [y, m, d] = String(k).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const PLATFORM = { x: 'X', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram' };
const HASHTAG_RE = /#[\p{L}\p{M}\p{N}_]+/gu;
const count = (arr, key) => { const o = {}; arr.forEach((x) => { const k = key(x); if (k != null) o[k] = (o[k] || 0) + 1; }); return o; };
const top = (o, n = 99) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Narratives for an allegation-and-rebuttal incident, from the reviewed verdicts.
const NARRATIVES = [
  { key: 'scam', topic: 'Scam and misuse-of-funds allegations', description: 'Claims that the foundation or its trust is a scam, misuses money or exists for tax benefit.',
    test: (it) => it.tone === 'negative' && /scam|misuse/i.test(it.category || '') },
  { key: 'genuine', topic: 'The original poster insists the video is genuine', description: 'The account that posted the allegation, and accounts backing it, saying the video is real and not edited.',
    test: (it) => it.tone === 'negative' && (it.isSeedAuthor || /insta|original|edited kaadu|not edited/i.test(it.text)) },
  { key: 'attack', topic: 'Other attacks on Mahesh Babu and his supporters', description: 'Insults, mockery and other criticism aimed at Mahesh Babu, his family or his fans.',
    test: (it) => it.tone === 'negative' },
  { key: 'legal', topic: 'Calls for legal action against the poster', description: 'Supporters asking the foundation or police to act: defamation, reporting, deletion.',
    test: (it) => it.tone === 'positive' && /case|defamation|legal|police|report|action|jail|delete|dlt/i.test(it.text) },
  { key: 'rebuttal', topic: '"Fake" and "another hospital" rebuttals', description: 'Posts saying the video is edited or fake, or that it concerns another hospital (Andhra Hospitals, Vijayawada; Padmavathi, Tirupati) and not the foundation.',
    test: (it) => it.tone === 'positive' && /fake|edit|andhra|ఆంధ్ర|padmavat|tirupat|vere hospital|another hospital|thumbnail|original|ఫేక్|mention/i.test(it.text) },
  { key: 'defence', topic: 'Defence of the foundation\'s work', description: 'Posts pointing to the surgeries the foundation has funded and the children it has helped.',
    test: (it) => it.tone === 'positive' && /operation|surger|kids|child|pillala|help|5000|1000|charity|trust|foundation|ఆపరేషన్|సర్జరీ|పిల్లల/i.test(it.text) },
  { key: 'fanwar', topic: 'Fan war: abuse of the poster and Prabhas fans', description: 'Mahesh Babu fans abusing the poster and Prabhas fans, whom they blame for the attack.',
    test: (it) => it.tone === 'positive' },
  { key: 'neutral', topic: 'Questions, help requests and side discussion', description: 'Neutral items: questions, requests for help from the foundation, side talk.',
    test: () => true },
];

const PLACES = [
  { place: 'Andhra Hospitals, Vijayawada', re: /andhra|ఆంధ్ర|vijayawada/i },
  { place: 'Padmavathi Hospital, Tirupati', re: /padmavat|tirupat|పద్మావతి/i },
  { place: 'Rainbow Children\'s Hospital', re: /rainbow|రెయిన్బో/i },
  { place: 'Hyderabad', re: /hyderabad|హైదరాబాద్/i },
];

const ENTITIES = [
  { name: 'Mahesh Babu Foundation / trust', re: /foundation|trust|ఫౌండేషన్|ట్రస్ట్|mbfoundationorg/i },
  { name: 'Mahesh Babu', re: /mahesh|మహేష్|\bmb\b|\bbob\b|mabbu|babu/i },
  { name: 'Prabhas and his fans', re: /prabhas|labour|lapbour|lpbour|kunti|\bpb\b|pebb|gaybhas/i },
  { name: 'The woman in the video', re: /swat?hi|ame |aame|ఆమె|she |lanja|actress|artist|pornstar/i },
  { name: 'Andhra Hospitals', re: /andhra|ఆంధ్ర/i },
  { name: 'Padmavathi Hospital', re: /padmavat|tirupat/i },
  { name: 'Namrata (Mahesh Babu\'s wife)', re: /namrata|mumbai|pellam/i },
  { name: 'Police and legal action', re: /police|case|defamation|legal|jail|bns|ipc/i },
];

const incidentMonitoringReport = (event) => inEventData(event, async () => {
  const since = event.start_date ? { published_at: { $gte: event.start_date } } : {};
  const posts = await Content.find({ event_ids: event.id, ...since })
    .select('id content_id platform author author_handle content_url text published_at engagement media raw_data.legacy').lean();
  const postById = new Map(posts.map((p) => [p.id, p]));
  const postTweetIds = new Set(posts.filter((p) => p.platform === 'x').map((p) => p.content_id));
  const comments = (await Comment.find({ content_id: { $in: posts.map((p) => p.id) } })
    .select('comment_id content_id author_display_name author_channel_id text like_count published_at').lean())
    .filter((c) => !postTweetIds.has(c.comment_id));
  const verdicts = new Map((await EventItemAnalysis.find({ event_id: event.id }).lean()).map((a) => [`${a.item_type}:${a.item_id}`, a]));
  const seeds = new Set(event.analysis?.x_threads || []);
  const seedAuthors = new Set(posts.filter((p) => seeds.has(p.content_id)).map((p) => String(p.author_handle || '').toLowerCase()));

  const toTone = (v) => (v.sentiment === 'supportive' ? 'positive' : v.sentiment === 'negative' ? 'negative' : 'neutral');
  const all = [];
  for (const p of posts) {
    const e = p.engagement || {};
    // Posts collected before the scanner's metric-name fix have likes/reposts 0; the raw tweet has them.
    const leg = p.raw_data?.legacy || {};
    const likes = e.likes || leg.favorite_count || 0;
    const shares = e.retweets || ((leg.retweet_count || 0) + (leg.quote_count || 0));
    const media = (p.media || [])[0];
    all.push({
      type: 'post', id: p.id, platform: p.platform, when: p.published_at, text: p.text || '',
      account: p.platform === 'x' && p.author_handle ? `@${p.author_handle}` : (p.author || p.author_handle || 'Unknown'),
      handle: String(p.author_handle || '').toLowerCase(), url: p.content_url,
      media: media ? (media.type === 'video' ? 'video' : 'image') : null, media_url: media?.url || null,
      likes, comments: e.comments || 0, shares, views: e.views || 0,
      verdict: verdicts.get(`post:${p.id}`) || null,
    });
  }
  for (const c of comments) {
    const parent = postById.get(c.content_id) || {};
    const handle = String(c.author_channel_id || '').toLowerCase();
    const url = parent.platform === 'x' ? `https://x.com/${c.author_channel_id || 'i/web'}/status/${c.comment_id}`
      : parent.platform === 'youtube' ? `${parent.content_url}&lc=${c.comment_id}` : parent.content_url;
    all.push({
      type: 'reply', id: c.comment_id, platform: parent.platform, when: c.published_at, text: c.text || '',
      // X replies by @handle, as posts are, so one person's posts and replies group together.
      account: parent.platform === 'x' && handle && handle !== 'unknown' ? `@${c.author_channel_id}` : (c.author_display_name || 'Unknown'),
      handle, url, media: null, media_url: null,
      likes: c.like_count || 0, comments: 0, shares: 0, views: 0,
      verdict: verdicts.get(`comment:${c.comment_id}`) || null,
    });
  }
  for (const it of all) {
    it.engagement = it.likes + it.comments + it.shares;
    it.score = Math.round(it.likes + 2 * it.comments + 3 * it.shares + it.views / 10);
    it.isSeedAuthor = seedAuthors.has(it.handle);
    if (it.verdict) { it.tone = toTone(it.verdict); it.category = it.verdict.category; it.severity = it.verdict.severity; it.summary = it.verdict.summary; }
  }
  const analysed = all.filter((it) => it.verdict);
  const excluded = analysed.filter((it) => it.verdict.about === false);
  const R = analysed.filter((it) => it.verdict.about !== false);   // relevant
  const N = R.length;
  const reviewed = R.filter((it) => it.verdict.model === 'manual-review').length;
  R.forEach((it) => {
    it.narrative = NARRATIVES.find((n) => n.test(it)).key;
    // "other" says nothing in a report: name what those negative posts do.
    if (it.tone === 'negative') {
      it.catLabel = it.category && it.category !== 'other' ? it.category
        : it.narrative === 'genuine' ? 'insists the video is genuine' : 'cheers the attack / other criticism';
    }
  });

  const byTone = (t) => R.filter((it) => it.tone === t);
  const neg = byTone('negative'); const posv = byTone('positive'); const neu = byTone('neutral');
  const platCounts = count(R, (it) => PLATFORM[it.platform] || it.platform);
  const platforms = top(platCounts).map(([name, n]) => ({ name, n }));
  const views = R.reduce((s, it) => s + it.views, 0);
  const engagement = R.reduce((s, it) => s + it.engagement, 0);
  const tags = count(R.flatMap((it) => (it.text.match(HASHTAG_RE) || []).map((h) => h.toLowerCase())), (h) => h);
  const topTag = top(tags, 1).find(([, v]) => v >= 3);   // a tag used once or twice is not a trend
  const sev = count(neg, (it) => it.severity || 'low');
  const dayKeys = [...new Set(R.map((it) => dayIST(it.when)))].sort().reverse();
  const from = dayKeys[dayKeys.length - 1]; const to = dayKeys[0];
  const period = from ? `${dayLong(from)} to ${dayLong(to)}` : '';

  // days
  const days = dayKeys.map((k) => {
    const d = R.filter((it) => dayIST(it.when) === k);
    const t = count(d, (it) => it.tone);
    const lead = top(count(d.filter((it) => it.narrative !== 'neutral'), (it) => it.narrative), 1)[0];
    const place = top(count(d.flatMap((it) => PLACES.filter((p) => p.re.test(it.text)).map((p) => p.place)), (p) => p), 1)[0];
    return { day: k, posts: d.length, positive: t.positive || 0, neutral: t.neutral || 0, negative: t.negative || 0,
      neg_pct: pct(t.negative || 0, d.length), critical_of: t.negative || 0,
      high_risk: d.filter((it) => it.tone === 'negative' && it.severity === 'high').length,
      leading: lead ? NARRATIVES.find((n) => n.key === lead[0]).topic : '—', place: place ? place[0] : '—' };
  });
  const peakDay = [...days].sort((a, b) => b.posts - a.posts)[0];

  // negative reach concentration
  const negPosts = neg.filter((it) => it.type === 'post');
  const negViews = negPosts.reduce((s, it) => s + it.views, 0);
  const byAcct = {};
  negPosts.forEach((it) => { byAcct[it.account] = byAcct[it.account] || { n: 0, views: 0 }; byAcct[it.account].n += 1; byAcct[it.account].views += it.views; });
  const [topNegAcct, topNegStat] = Object.entries(byAcct).sort((a, b) => b[1].views - a[1].views)[0] || ['—', { n: 0, views: 0 }];
  const seedPost = R.find((it) => it.type === 'post' && posts.find((p) => p.id === it.id && seeds.has(p.content_id)));
  const topSup = [...posv].filter((it) => it.type === 'post').sort((a, b) => b.views - a.views).slice(0, 3);
  const catNeg = top(count(neg, (it) => it.catLabel));
  const rebuttals = R.filter((it) => it.narrative === 'rebuttal').length;
  const legal = R.filter((it) => it.narrative === 'legal').length;
  const ratio = neg.length ? Math.round((posv.length / neg.length) * 10) / 10 : null;
  const n = (v) => Number(v || 0).toLocaleString('en-IN');

  // keywords (share of voice)
  const kwCounts = (event.keywords || []).map((k) => ({ term: k.keyword, n: R.filter((it) => it.text.toLowerCase().includes(String(k.keyword).toLowerCase())).length }))
    .filter((k) => k.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);

  // places (hospitals named)
  const places = PLACES.map((p) => {
    const its = R.filter((it) => p.re.test(it.text));
    const ex = [...its].sort((a, b) => (b.views + b.engagement) - (a.views + a.engagement))[0];
    return { place: p.place, posts: its.length, negative: its.filter((it) => it.tone === 'negative').length, context: ex ? ex.summary : '' };
  }).filter((p) => p.posts > 0).sort((a, b) => b.posts - a.posts);
  const ptDays = [...dayKeys];
  const place_trend = { days: ptDays, rows: places.map((p) => {
    const re = PLACES.find((x) => x.place === p.place).re;
    const its = R.filter((it) => re.test(it.text));
    const by_day = count(its, (it) => dayIST(it.when));
    return { place: p.place, by_day, total: its.length, neg_pct: pct(its.filter((it) => it.tone === 'negative').length, its.length) };
  }) };

  // tone blocks
  const NAME = Object.fromEntries(NARRATIVES.map((x) => [x.key, x.topic]));
  const block = (list, stanceLabel) => ({
    n: list.length, pct: pct(list.length, N),
    platforms: top(count(list, (it) => PLATFORM[it.platform] || it.platform)).map(([k, v]) => ({ k, v })),
    stance: [{ k: stanceLabel, v: list.length }],
    narratives: top(count(list, (it) => NAME[it.narrative]), 3).map(([k, v]) => ({ k, v })),
    hashtags: top(count(list.flatMap((it) => (it.text.match(HASHTAG_RE) || []).map((h) => h.toLowerCase())), (h) => h), 4).map(([k]) => k),
    engagement: list.reduce((s, it) => s + it.engagement, 0),
  });

  const sumOf = (it) => it.summary || it.text.slice(0, 200);
  const row = (it) => ({ when: it.when, platform: PLATFORM[it.platform] || it.platform, account: it.account, text: sumOf(it), url: it.url, media: it.media, media_url: it.media_url, engagement: it.engagement, views: it.views });
  const reach = (it) => it.views + it.engagement * 10;

  // influencers
  const accts = {};
  R.filter((it) => it.type === 'post').forEach((it) => {
    const a = accts[it.account] || (accts[it.account] = { name: it.account, platform: PLATFORM[it.platform] || it.platform, posts: 0, score: 0, likes: 0, shares: 0, comments: 0, views: 0, tones: {}, best: null });
    a.posts += 1; a.score += it.score; a.likes += it.likes; a.shares += it.shares; a.comments += it.comments; a.views += it.views; a.tones[it.tone] = (a.tones[it.tone] || 0) + 1;
    if (!a.best || it.score > a.best.score) a.best = it;
  });
  const MOSTLY = { positive: 'defends the foundation', negative: 'attacks the foundation', neutral: 'neutral' };
  const infRows = Object.values(accts).sort((a, b) => b.score - a.score).slice(0, 15)
    .map((a) => {
      // Most frequent stance; on a tie a definite stance wins over neutral.
      const PRI = { negative: 2, positive: 1, neutral: 0 };
      const tone = Object.entries(a.tones).sort((x, y) => y[1] - x[1] || PRI[y[0]] - PRI[x[0]])[0][0];
      return { name: a.name, type: 'Account', platform: a.platform, posts: a.posts, score: a.score, views: a.views, likes: a.likes,
        tone, mostly: MOSTLY[tone], example: a.best ? { text: a.best.summary || a.best.text.slice(0, 160), url: a.best.url } : null };
    });
  const allA = Object.values(accts);

  // narratives section
  const narratives = NARRATIVES.map((x) => {
    const its = R.filter((it) => it.narrative === x.key);
    if (!its.length) return null;
    const peakOf = top(count(its, (it) => dayIST(it.when)), 1)[0];
    const trend = peakOf ? `peak ${dayLong(peakOf[0])}` : '';
    return { topic: x.topic, n: its.length, pct: pct(its.length, N), trend,
      platforms: top(count(its, (it) => PLATFORM[it.platform] || it.platform)).map(([k, v]) => `${k} ${v}`).join(', '),
      description: x.description, examples: [...its].sort((a, b) => reach(b) - reach(a)).slice(0, 3).map(row) };
  }).filter(Boolean);

  // entities
  const entities = ENTITIES.map((e) => {
    const its = R.filter((it) => e.re.test(it.text));
    const t = count(its, (it) => it.tone);
    return { name: e.name, n: its.length, positive: t.positive || 0, neutral: t.neutral || 0, negative: t.negative || 0, neg_pct: pct(t.negative || 0, its.length) };
  }).filter((e) => e.n > 0).sort((a, b) => b.n - a.n);

  const withMedia = R.filter((it) => it.type === 'post' && it.media);
  const intel = [];
  if (peakDay) intel.push({ title: `Public conversation peaked on ${dayLong(peakDay.day)}`,
    body: `${n(peakDay.posts)} relevant posts and replies on ${dayLong(peakDay.day)}, about ${Math.round((peakDay.posts / Math.max(1, median(days.map((d) => d.posts)))) * 10) / 10}× the median day (${n(median(days.map((d) => d.posts)))}); ${peakDay.neg_pct}% negative toward the foundation.`,
    note: 'X search returns the newest posts first and replies are collected from the most-replied posts, so the latest days are over-represented; read peaks as directional.' });
  if (negPosts.length) intel.push({ title: 'The negative side is concentrated in one account',
    body: `${topNegAcct} wrote ${n(neg.filter((it) => it.account === topNegAcct).length)} of the ${n(neg.length)} negative posts and replies (${n(topNegStat.n)} posts, ${n(neg.filter((it) => it.account === topNegAcct && it.type === 'reply').length)} replies) and has ${pct(topNegStat.views, negViews)}% of the views on negative posts (${n(topNegStat.views)} of ${n(negViews)}).${seedPost ? ` Its original post alone has ${n(seedPost.views)} views.` : ''}` });
  intel.push({ title: 'Defenders far outnumber critics',
    body: `${n(posv.length)} posts and replies defend the foundation against ${n(neg.length)} that attack it${ratio ? ` (${ratio} to 1)` : ''}. The most-viewed defending posts: ${topSup.map((it) => `${it.account} (${n(it.views)} views)`).join(', ') || '—'}.` });
  if (catNeg.length) intel.push({ title: 'What the negative posts allege',
    body: `${catNeg.map(([k, v]) => `${k} ${n(v)}`).join(' · ')}. ${n(sev.high || 0)} are serious allegations (fraud, tax evasion), ${n(sev.medium || 0)} medium, ${n(sev.low || 0)} low.` });
  intel.push({ title: 'The video is disputed as misattributed',
    body: `${n(rebuttals)} posts and replies say the video is edited or fake, or concerns another hospital${places.length ? ` (${places.slice(0, 2).map((p) => p.place).join('; ')})` : ''}; the original poster maintains it is genuine and from an Instagram page. ${n(legal)} more ask for legal action against the poster.` });

  const attention = [];
  if (seedPost) attention.push({ severity: 'high', title: `The original allegation reached ${n(seedPost.views)} views`,
    body: `${seedPost.account}, ${dayLong(dayIST(seedPost.when))}: "${seedPost.text.slice(0, 120)}". It remains up; the account has followed it with ${n(Math.max(0, topNegStat.n - 1))} more posts defending it.` });
  const highs = neg.filter((it) => it.severity === 'high').sort((a, b) => reach(b) - reach(a));
  if (highs.length) attention.push({ severity: 'high', title: `${n(highs.length)} serious allegations (fraud, tax evasion)`,
    body: highs.slice(0, 3).map((it) => `${it.account}: ${it.summary}`).join(' · ') });
  attention.push({ severity: 'medium', title: `Rebuttals dominate: ${n(posv.length)} defending vs ${n(neg.length)} attacking`,
    body: `The rebuttal ("fake", "another hospital") is already circulating widely; official clarification would answer the remaining allegations.` });
  if (legal) attention.push({ severity: 'low', title: `${n(legal)} posts ask for legal action`,
    body: 'Supporters are tagging the foundation, police and the Mahesh Babu team asking for defamation or cyber-crime action.' });

  // ── facts for the 2-page executive brief (company template) ──
  const seedDoc = seeds.size ? await Content.findOne({ platform: 'x', content_id: { $in: [...seeds] } })
    .select('raw_data.core author_handle').lean() : null;
  const u = seedDoc?.raw_data?.core?.user_results?.result || {};
  const ul = u.legacy || {}; const uc = u.core || {};
  const negBy = (acct) => neg.filter((it) => it.account === acct);
  const allegations = top(count(neg, (it) => it.catLabel)).map(([k, v]) => {
    const its = neg.filter((it) => it.catLabel === k).sort((a, b) => reach(b) - reach(a));
    return { label: k, n: v, serious: its.filter((it) => it.severity === 'high').length, example: its[0] ? row(its[0]) : null };
  });
  const brief = {
    period_from: from, period_to: to, relevant: N, collected: analysed.length,
    negative: neg.length, positive: posv.length, neutral: neu.length, serious: sev.high || 0,
    negative_pct: pct(neg.length, N), positive_pct: pct(posv.length, N), ratio,
    rebuttals, legal,
    scam: R.filter((it) => it.narrative === 'scam').length, genuine: R.filter((it) => it.narrative === 'genuine').length,
    insults: neg.filter((it) => it.catLabel === 'abuse / insult').length,
    peak: peakDay ? { day: peakDay.day, posts: peakDay.posts } : null, last_day: days[0] ? { day: days[0].day, posts: days[0].posts } : null,
    seed: seedPost ? { account: seedPost.account, when: seedPost.when, text: seedPost.text, views: seedPost.views, engagement: seedPost.engagement, url: seedPost.url } : null,
    root: { account: topNegAcct, items: negBy(topNegAcct).length, posts: topNegStat.n, replies: negBy(topNegAcct).filter((it) => it.type === 'reply').length,
      view_share: pct(topNegStat.views, negViews), views: topNegStat.views },
    root_profile: seedDoc ? {
      handle: `@${uc.screen_name || ul.screen_name || seedDoc.author_handle}`, name: uc.name || ul.name || '',
      created_at: uc.created_at || ul.created_at || null, followers: ul.followers_count ?? null, following: ul.friends_count ?? null,
      posts: ul.statuses_count ?? null, likes_given: ul.favourites_count ?? null,
      bio: u.profile_bio?.description || ul.description || '', location: u.location?.location || ul.location || '',
      verified: !!(u.is_blue_verified || ul.verified),
    } : null,
    defenders: topSup.map((it) => ({ account: it.account, views: it.views, text: sumOf(it), url: it.url })),
    hospitals: places.map((p) => p.place),
    allegations,
    negative_accounts_total: new Set(neg.map((it) => it.account)).size,   // posts and replies
  };

  const summary = [
    { label: 'In brief', text: `Between ${dayLong(from)} and ${dayLong(to)}, ${n(N)} relevant public posts and replies (${platforms.map((p) => `${p.name} ${n(p.n)}`).join(', ')}) discussed the Mahesh Babu Foundation, drawing about ${n(engagement)} engagements and ${n(views)} views. Measured toward the foundation, ${pct(posv.length, N)}% defend it, ${pct(neu.length, N)}% are neutral and ${pct(neg.length, N)}% attack it. ${n(neg.length)} items attack it: ${n(R.filter((it) => it.narrative === 'scam').length)} allege a scam, misuse of funds or tax evasion (${n(sev.high || 0)} of them serious), ${n(R.filter((it) => it.narrative === 'genuine').length)} insist the video is genuine, and the rest are insults and mockery; ${n(posv.length)} defend it. ${topNegAcct} accounts for ${pct(topNegStat.views, negViews)}% of the views on negative posts.` },
    { label: 'What happened', text: seedPost
      ? `On ${dayLong(dayIST(seedPost.when))} ${seedPost.account} posted a video of a mother's complaint captioned "${seedPost.text.slice(0, 80)}", alleging a scam in Mahesh Babu's trust. It reached ${n(seedPost.views)} views. Replies and quote posts dispute it: ${n(rebuttals)} say the video is edited or concerns another hospital, and ${n(legal)} ask for legal action.`
      : 'Allegations against the foundation circulated on social media and were widely disputed.' },
    { label: 'When and where', text: `Online — ${platforms.map((p) => p.name).join(', ')} — mainly a Telugu-speaking audience in Andhra Pradesh, ${dayLong(from)} to ${dayLong(to)}.` },
    { label: 'Who is involved', text: `The Mahesh Babu Foundation (@MBfoundationorg); the poster ${topNegAcct}; Mahesh Babu fans defending the foundation; replies describe the attacking side as Prabhas fans.${places.length ? ` Hospitals named: ${places.map((p) => p.place).join('; ')}.` : ''}` },
    { label: 'Online discussion', text: `${n(N)} relevant posts and replies with about ${n(engagement)} engagements. Negative ${n(neg.length)} · neutral ${n(neu.length)} · defending ${n(posv.length)}. Leading narratives: ${narratives.slice().sort((a, b) => b.n - a.n).slice(0, 3).map((x) => `${x.topic} (${x.pct}%)`).join(', ')}.` },
  ];

  const sbp = Object.entries(platCounts).map(([name]) => {
    const its = R.filter((it) => (PLATFORM[it.platform] || it.platform) === name);
    const t = count(its, (it) => it.tone);
    return { platform: name, posts: its.length, supportive: t.positive || 0, critical: t.negative || 0, neutral: t.neutral || 0, unclear: 0, positive: t.positive || 0, negative: t.negative || 0 };
  });

  return {
    meta: {
      name: 'Mahesh Babu Foundation', role: event.analysis?.subject ? 'Allegations and public response' : '',
      subject_label: 'the Mahesh Babu Foundation', party: '', base: 'Public discussion: allegations against the foundation and the response',
      period, generated: dayLong(dayIST(new Date())), relevant: N, collected: analysed.length, excluded: excluded.length,
      platforms,
    },
    window: { from, to },
    tiles: {
      relevant: N, lead: platforms[0] ? { name: platforms[0].name, n: platforms[0].n } : null, places: places.length,
      negative: neg.length, engagement, positive_pct: pct(posv.length, N), neutral_pct: pct(neu.length, N), negative_pct: pct(neg.length, N),
      high_critical: sev.high || 0, top_tag: topTag ? { tag: topTag[0], n: topTag[1] } : null,
    },
    tone: { positive: posv.length, neutral: neu.length, negative: neg.length },
    stance: { supportive: posv.length, critical: neg.length, neutral: neu.length, unclear: 0 },
    bands: { critical: 0, high: sev.high || 0, medium: sev.medium || 0, low: N - (sev.high || 0) - (sev.medium || 0) },
    summary, intel, attention, brief,
    keywords: kwCounts,
    days, peak: peakDay ? { day: peakDay.day, posts: peakDay.posts } : null,
    place_trend: { days: [], rows: [] }, places,
    activity: (() => {
      const items = NARRATIVES.filter((x) => x.key !== 'neutral').map((x) => {
        const its = R.filter((it) => it.narrative === x.key);
        if (!its.length) return null;
        const dk = its.map((it) => dayIST(it.when)).sort();
        const busiest = top(count(its, (it) => dayIST(it.when)), 1)[0];
        const ex = [...its].sort((a, b) => reach(b) - reach(a))[0];
        return { type: x.topic, n: its.length, critical: its.filter((it) => it.tone === 'negative').length,
          first: dk[0], last: dk[dk.length - 1], busiest: busiest ? busiest[0] : dk[0], place: '—', example: row(ex) };
      }).filter(Boolean).sort((a, b) => (b.critical > 0) - (a.critical > 0) || b.n - a.n);   // negative activity first
      return { total: items.reduce((s2, a) => s2 + a.n, 0), in_window: N, lead: platforms[0] ? { name: platforms[0].name } : null, engagement, items };
    })(),
    stance_by_platform: sbp,
    tone_blocks: { positive: block(posv, 'defending'), negative: block(neg, 'attacking'), neutral: block(neu, 'neutral') },
    // Every negative post and reply, most reach first.
    top_negative: [...neg].sort((a, b) => reach(b) - reach(a)).map(row),
    negative_accounts: (() => {
      const g = {};
      neg.forEach((it) => {
        const a = g[it.account] || (g[it.account] = { account: it.account, platform: PLATFORM[it.platform] || it.platform, items: 0, views: 0, engagement: 0, last: it.when, list: [] });
        a.items += 1; a.views += it.views; a.engagement += it.engagement; a.list.push(it);
        if (new Date(it.when) > new Date(a.last)) a.last = it.when;
      });
      const rows = Object.values(g).sort((a, b) => b.views - a.views || b.items - a.items || b.engagement - a.engagement).map((a) => {
        const best = [...a.list].sort((x, y) => reach(y) - reach(x));
        const claims = [...new Set(best.map((it) => it.summary).filter(Boolean))].slice(0, 2).join(' · ');
        return { account: a.account, platform: a.platform, items: a.items, views: a.views, engagement: a.engagement, last: a.last, claims, example: row(best[0]) };
      });
      const totalViews = rows.reduce((s, r) => s + r.views, 0);
      return { accounts: rows.length, items: neg.length, top: rows[0]?.account, top_share: pct(rows[0]?.views || 0, totalViews), rows,
        note: 'Every account that posted or replied with content attacking the foundation, most-viewed first. Views are counted for posts; replies show their likes in the register below.' };
    })(),
    risk: {
      rows: highs.slice(0, 15).map((it) => ({ ...row(it), band: 'high', why: `${it.catLabel}: serious allegation stated as fact` })),
      medium_rows: neg.filter((it) => it.severity === 'medium').sort((a, b) => reach(b) - reach(a)).slice(0, 10).map((it) => ({ ...row(it), why: it.catLabel })),
    },
    entities,
    influencers: { rows: infRows, public_accounts: allA.length, top_platform: platforms[0]?.name, top_score: infRows[0]?.score || 0,
      likes: allA.reduce((s, a) => s + a.likes, 0), shares: allA.reduce((s, a) => s + a.shares, 0), comments: allA.reduce((s, a) => s + a.comments, 0) },
    narratives,
    claims: neg.filter((it) => /scam|misuse|publicity/i.test(it.category || '')).sort((a, b) => reach(b) - reach(a)).slice(0, 15)
      .map((it) => ({ ...row(it), why: `Unverified allegation (${it.catLabel})` })),
    evidence: [...withMedia].sort((a, b) => reach(b) - reach(a)).slice(0, 12).map(row),
    footage: withMedia.filter((it) => it.media === 'video').sort((a, b) => b.views - a.views).slice(0, 12).map(row),
    closing: `${n(neg.length)} of ${n(N)} relevant posts and replies attack the foundation, and the negative reach is concentrated in the account that posted the allegation. The response is overwhelmingly defensive: ${n(posv.length)} items dispute the claim or defend the foundation's work, many saying the video concerns another hospital.`,
    review_coverage: { shown: N, reviewed },
    no_critical_band: true,
    notes: {
      influencers: 'Engagement score = likes + 2×comments + 3×shares + views/10. Accounts that posted relevant posts, highest score first. Ranking reflects measurable reach, not intent.',
      medium: 'Accusations, insistence that the video is genuine, and abuse aimed at Mahesh Babu or his fans. Tracked, not escalated.',
      risk: 'High = serious allegations stated as fact (fraud, tax evasion); medium = accusations or anger; low = mild criticism, mockery and all non-negative posts. Criticism and allegations are tracked, not judged true or false.',
    },
  };
});

module.exports = { incidentMonitoringReport };
