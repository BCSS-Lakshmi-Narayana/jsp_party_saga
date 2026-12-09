/**
 * incidentReport — the report for an incident event (GET /api/events/:id/incident),
 * as a self-contained HTML document rendered to PDF by the server
 * (POST /cm-dashboard/brief/pdf, the same renderer as the CM brief). If the
 * renderer is unavailable the HTML itself is downloaded; it prints from any browser.
 */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => Number(v || 0).toLocaleString('en-IN');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—');
const PLATFORM = { x: 'X (Twitter)', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', unknown: 'Other' };
const plat = (p) => PLATFORM[p] || p;

const bar = (neg, neu, sup) => {
  const t = neg + neu + sup;
  if (!t) return '<div class="bar"></div>';
  return `<div class="bar"><span class="neg" style="width:${(neg / t) * 100}%"></span><span class="neu" style="width:${(neu / t) * 100}%"></span><span class="sup" style="width:${(sup / t) * 100}%"></span></div>`;
};

export const buildIncidentReportHtml = (d) => {
  const s = d.sentiment;
  const all = {
    total: s.posts.total + s.comments.total,
    negative: s.posts.negative + s.comments.negative,
    neutral: s.posts.neutral + s.comments.neutral,
    supportive: s.posts.supportive + s.comments.supportive,
  };
  const period = d.window.from || d.window.to
    ? `${d.window.from ? fmtDate(d.window.from) : 'start'} – ${d.window.to ? fmtDate(d.window.to) : 'today'}`
    : `${fmtDate(d.event.start_date)} – ${fmtDate(d.generated_at)} (whole event)`;
  const maxDay = Math.max(1, ...d.by_day.map((x) => x.total));

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.event.name)} — incident report</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', 'Noto Sans Telugu', 'Noto Sans', Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
  h1 { font-size: 19px; margin: 0 0 2px; } h2 { font-size: 13px; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e2e8f0; }
  .muted { color: #64748b; } .small { font-size: 9.5px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
  .kpi .v { font-size: 20px; font-weight: 700; } .kpi .l { color: #475569; font-size: 10px; }
  .neg-t { color: #b91c1c; } .sup-t { color: #15803d; }
  .bar { display: flex; height: 7px; border-radius: 4px; overflow: hidden; background: #f1f5f9; }
  .bar span { display: block; height: 100%; } .bar .neg { background: #dc2626; } .bar .neu { background: #94a3b8; } .bar .sup { background: #16a34a; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  th { font-size: 9.5px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .item { border: 1px solid #f1f5f9; border-left: 3px solid #dc2626; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; page-break-inside: avoid; }
  .item.sup { border-left-color: #16a34a; }
  .tag { display: inline-block; border-radius: 4px; padding: 0 5px; font-size: 9px; font-weight: 600; background: #fee2e2; color: #991b1b; margin-right: 4px; }
  .tag.sev-high { background: #991b1b; color: #fff; } .tag.cat { background: #f1f5f9; color: #334155; }
  a { color: #1d4ed8; text-decoration: none; word-break: break-all; }
  .day { display: grid; grid-template-columns: 70px 1fr 90px; gap: 6px; align-items: center; margin: 2px 0; }
  .note { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; margin-top: 10px; }
</style></head><body>
  <h1>${esc(d.event.name)}</h1>
  <div class="muted">Subject: ${esc(d.event.subject)} · Period: ${esc(period)} · Generated ${esc(fmtDateTime(d.generated_at))} IST</div>

  <div class="kpis">
    <div class="kpi"><div class="v">${n(d.collected.posts)} <span class="muted small">posts</span></div><div class="l">${n(d.collected.comments)} comments collected</div></div>
    <div class="kpi"><div class="v neg-t">${n(all.negative)} <span class="small">(${pct(all.negative, all.total)}%)</span></div><div class="l">Negative about the subject</div></div>
    <div class="kpi"><div class="v sup-t">${n(all.supportive)} <span class="small">(${pct(all.supportive, all.total)}%)</span></div><div class="l">Defending / supportive</div></div>
    <div class="kpi"><div class="v">${n(d.by_severity.high)}</div><div class="l">High-severity allegations</div></div>
  </div>
  <div style="margin-top:8px">${bar(all.negative, all.neutral, all.supportive)}</div>
  <div class="note small muted">Items about the subject: ${n(all.total)} (posts ${n(s.posts.total)} · comments ${n(s.comments.total)}). ${n(d.collected.not_about_subject)} collected items were not about the subject and are excluded.${d.collected.pending ? ` ${n(d.collected.pending)} items are still being analysed.` : ''} Every verdict is backed by words quoted from the item.</div>

  <div class="two">
    <div>
      <h2>By platform</h2>
      <table><tr><th>Platform</th><th class="num">Items</th><th class="num">Negative</th><th class="num">Supportive</th><th style="width:35%"></th></tr>
      ${d.by_platform.map((p) => `<tr><td>${esc(plat(p.platform))}</td><td class="num">${n(p.total)}</td><td class="num neg-t">${n(p.negative)} (${pct(p.negative, p.total)}%)</td><td class="num sup-t">${n(p.supportive)}</td><td>${bar(p.negative, p.neutral, p.supportive)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No items yet.</td></tr>'}
      </table>
    </div>
    <div>
      <h2>What the negative items allege</h2>
      <table><tr><th>Allegation</th><th class="num">Items</th></tr>
      ${d.by_category.map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${n(c.n)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">None yet.</td></tr>'}
      </table>
      <div class="small muted" style="margin-top:4px">Severity: high ${n(d.by_severity.high)} · medium ${n(d.by_severity.medium)} · low ${n(d.by_severity.low)}</div>
    </div>
  </div>

  <h2>Day by day</h2>
  ${d.by_day.map((x) => `<div class="day"><span>${esc(fmtDate(x.day))}</span><div class="bar" style="width:${Math.max(4, (x.total / maxDay) * 100)}%"><span class="neg" style="width:${pct(x.negative, x.total)}%"></span><span class="neu" style="width:${pct(x.neutral, x.total)}%"></span><span class="sup" style="width:${pct(x.supportive, x.total)}%"></span></div><span class="num small"><b class="neg-t">${n(x.negative)}</b> neg / ${n(x.total)}</span></div>`).join('') || '<div class="muted">No dated items yet.</div>'}

  <h2>Most-engaged negative posts</h2>
  ${d.top_negative_posts.slice(0, 15).map((p) => `<div class="item">
    <div>${p.severity === 'high' ? '<span class="tag sev-high">HIGH</span>' : ''}<span class="tag cat">${esc(p.category || 'negative')}</span><b>${esc(p.author || p.handle || 'Unknown')}</b> <span class="muted">· ${esc(plat(p.platform))} · ${esc(fmtDateTime(p.published_at))} · ${n(p.engagement?.views)} views · ${n(p.engagement?.likes)} likes</span></div>
    <div>${esc(p.text)}</div>
    <div class="small muted">${esc(p.summary)}${p.url ? ` · <a href="${esc(p.url)}">${esc(p.url)}</a>` : ''}</div></div>`).join('') || '<div class="muted">None yet.</div>'}

  <h2>Most-liked negative comments</h2>
  ${d.top_negative_comments.slice(0, 15).map((c) => `<div class="item">
    <div><span class="tag cat">${esc(c.category || 'negative')}</span><b>${esc(c.author || 'Unknown')}</b> <span class="muted">· ${esc(plat(c.platform))} · ${n(c.likes)} likes · on a post by ${esc(c.post_author || '—')}</span></div>
    <div>${esc(c.text)}</div>
    <div class="small muted">${esc(c.summary)}${c.post_url ? ` · <a href="${esc(c.post_url)}">${esc(c.post_url)}</a>` : ''}</div></div>`).join('') || '<div class="muted">None yet.</div>'}

  <div class="two">
    <div>
      <h2>Accounts spreading negative posts</h2>
      <table><tr><th>Account</th><th>Platform</th><th class="num">Neg. posts</th><th class="num">Views</th></tr>
      ${d.amplifiers.map((a) => `<tr><td>${esc(a.author)}${a.handle && a.handle !== a.author ? ` <span class="muted small">@${esc(a.handle)}</span>` : ''}</td><td>${esc(plat(a.platform))}</td><td class="num">${n(a.posts)}</td><td class="num">${n(a.views)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}
      </table>
    </div>
    <div>
      <h2>Hashtags in negative items</h2>
      <div>${d.hashtags.map((h) => `<span class="tag cat">${esc(h.tag)} · ${n(h.n)}</span>`).join(' ') || '<span class="muted">None.</span>'}</div>
      <h2>Voices defending the subject</h2>
      ${d.top_supportive.slice(0, 5).map((x) => `<div class="item sup"><b>${esc(x.author || 'Unknown')}</b> <span class="muted">· ${esc(plat(x.platform))}</span><div>${esc(x.text)}</div></div>`).join('') || '<div class="muted">None yet.</div>'}
    </div>
  </div>

  <div class="note small muted">Monitored keywords: ${esc((d.event.keywords || []).join(' · '))}. Platforms: ${esc((d.event.platforms || []).map(plat).join(', '))}. Sentiment is towards the subject, read by AI from each post and comment and kept only when the item contains words that show it.</div>
</body></html>`;
};

const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/** Download the report as PDF (server-rendered); falls back to the HTML file. Returns 'pdf' or 'html'. */
/**
 * Render any report HTML to PDF through the app's renderer (POST /cm-dashboard/brief/pdf)
 * and save it; falls back to saving the HTML. footer 'page' = "Page N of M" only.
 */
export const downloadHtmlAsPdf = async (html, name, api, { footer, chrome } = {}) => {
  try {
    const res = await api.post('/cm-dashboard/brief/pdf', { html, filename: name, ...(footer ? { footer } : {}), ...(chrome ? { chrome } : {}) }, { responseType: 'blob', timeout: 120000 });
    const blob = res?.data;
    if (!blob || blob.size === 0 || (blob.type && blob.type.includes('json'))) throw new Error('no PDF');
    saveBlob(blob, `${name}.pdf`);
    return 'pdf';
  } catch (err) {
    console.warn(`[report] PDF render failed (${err.message}); downloading HTML instead.`);
    saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${name}.html`);
    return 'html';
  }
};

export const downloadIncidentReport = async (data, api) => {
  const html = buildIncidentReportHtml(data);
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const name = `${String(data.event.name).replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 60)}_${day}`;
  try {
    const res = await api.post('/cm-dashboard/brief/pdf', { html, filename: name }, { responseType: 'blob', timeout: 90000 });
    const blob = res?.data;
    if (!blob || blob.size === 0 || (blob.type && blob.type.includes('json'))) throw new Error('no PDF');
    saveBlob(blob, `${name}.pdf`);
    return 'pdf';
  } catch (err) {
    console.warn(`[incident report] PDF render failed (${err.message}); downloading HTML instead.`);
    saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${name}.html`);
    return 'html';
  }
};
