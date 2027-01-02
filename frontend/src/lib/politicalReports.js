/**
 * politicalReports — the two client reports, built to the received template
 * ("SAGA Political Intelligence – Report Templates").
 *
 *   buildExecutiveBriefHtml       Executive Brief, 2–3 pages
 *   buildPoliticianReportHtml     Politician Sentiment Report, 4–6 pages
 *
 * Data: GET /api/cm-dashboard/political-report (services/politicalReportService).
 * Rendered to PDF by POST /api/cm-dashboard/brief/pdf with a running header
 * and "Page N of M" footer (see `reportChrome`).
 *
 * ── INTELLIGENCE, NOT A DATA DUMP ────────────────────────────────────
 * Every block answers "so what": a verdict and a decision first, every number
 * against the previous period, stories rather than categories, risks with a
 * response and a deadline, and opportunities as well as threats.
 *
 * ── NOTHING THAT CANNOT BE SHOWN ─────────────────────────────────────
 * Rows and sections whose data was not collected (reach, follower counts,
 * bot detection, news when none was collected, emotion below its floor) are
 * left out — never printed as zero or as a placeholder. Volume changes are
 * shown only when the two periods were collected at a comparable volume.
 *
 * ── COMPANY DESIGN ───────────────────────────────────────────────────
 * Same look as the company brief template (lib/companyBriefTemplate.js):
 * tiled company mark as a watermark, source strip, title block with the
 * reporting period and the company mark, "About" box, blue-bar headings,
 * indicator cards, light-blue tables. Static HTML: the PDF renderer runs
 * without JavaScript, so the mark is a data: URI and the charts are SVG.
 *
 * One import only (the mark); preview scripts substitute it when they
 * evaluate this file directly.
 */
import { BCSS_MARK, BCSS_WATERMARK } from './bcssLogo';

/* ── formatting ───────────────────────────────────────────────────────── */
const arr = (v) => (Array.isArray(v) ? v : []);
const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const n = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-IN'));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/* Dates print in India time: a window starting 18 Oct 00:00 IST is 17 Oct 18:30 UTC. */
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const fmtDate = (d) => {
    if (!d) return '';
    const raw = new Date(d);
    const x = /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? raw : new Date(raw.getTime() + IST_OFFSET_MS);
    if (Number.isNaN(x.getTime())) return String(d);
    return `${String(x.getUTCDate()).padStart(2, '0')} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
};
/** dd/mm/yy, for the title block. */
const fmtShort = (d) => {
    const x = new Date(new Date(d).getTime() + IST_OFFSET_MS);
    if (Number.isNaN(x.getTime())) return '';
    return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${String(x.getUTCFullYear()).slice(2)}`;
};
const fmtDay = (iso) => {
    const x = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(x.getTime()) ? String(iso) : `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
};
const fmtIst = (d) => {
    const x = new Date(new Date(d).getTime() + IST_OFFSET_MS);
    if (Number.isNaN(x.getTime())) return '';
    return `${fmtDate(d)}, ${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} IST`;
};
const signed = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`);
const pctTxt = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 10) / 10}%`);
/** A percentage with the count behind it: "59.1% (1,021)". */
const pc = (v, count) => (v === null || v === undefined ? '—'
    : `${pctTxt(v)}${count === null || count === undefined ? '' : ` (${n(count)})`}`);

const COLOR = { pos: '#15803d', neg: '#b91c1c', neu: '#64748b', amber: '#b45309' };
const leaningOf = (net) => (net === null || net === undefined ? null : net >= 20 ? 'favourable' : net <= -20 ? 'unfavourable' : 'mixed');
const toneChip = (label) => {
    const l = String(label || '').toLowerCase();
    const cls = /pos|support|favour/.test(l) ? 'pos' : /neg|hostile|critic|unfav/.test(l) ? 'neg' : 'neu';
    return `<span class="chip chip-${cls}">${esc(label || '—')}</span>`;
};
const sevChip = (s) => `<span class="sev sev-${String(s || 'low').toLowerCase()}">${esc(s)}</span>`;

const STATE_CODE = { 'andhra pradesh': 'AP', karnataka: 'KA', chhattisgarh: 'CG', maharashtra: 'MH', goa: 'GA', telangana: 'TS' };
const reportIdOf = (data, kind) => {
    const st = STATE_CODE[String(data?.state || '').toLowerCase()] || String(data?.state || 'XX').slice(0, 2).toUpperCase();
    const day = String(data?.window?.to || '').slice(0, 10).replace(/-/g, '');
    const seed = `${data?.leader || 'state'}|${data?.window?.from}|${data?.window?.to}|${data?.generated_at}`;
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = ((h * 31) + seed.charCodeAt(i)) >>> 0;
    return `${st}-${kind}-${day}-${h.toString(36).toUpperCase().slice(-4)}`;
};
const reportNameOf = (data, opts) => {
    const st = data?.state || opts?.stateName || '';
    return st ? `${st} Political Report` : (opts?.appName || 'Political Report');
};

/* ── building blocks ──────────────────────────────────────────────────── */
const table = (headers, rows, cls = '') => {
    const body = arr(rows).filter(Boolean);
    if (!body.length) return '';
    return `<table class="${cls}"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
};
const section = (num, title, body) => (String(body || '').trim()
    ? `<section class="sec"><h2><span>${num ? `${num}. ` : ''}${esc(title)}</span></h2>${body}</section>` : '');
const sowhat = (text) => (text ? `<p class="sowhat"><b>So what:</b> ${text}</p>` : '');

/**
 * Sections are numbered as they are printed, so a section left out (no data)
 * never leaves a gap in the numbering.
 */
const numbered = (blocks) => {
    let i = 0;
    return blocks.map(([title, body]) => {
        if (!String(body || '').trim()) return '';
        i += 1;
        return section(i, title, body);
    }).join('');
};

/** Change cell: arrow, sign and colour; "better" decides which way is green. */
const changeCell = (row, better = 'up') => {
    if (row.not_comparable) return '<span class="muted">n/c</span>';
    if (row.delta === null || row.delta === undefined) return '<span class="muted">—</span>';
    const d = row.delta;
    const unit = row.kind === 'pts' ? ' pts' : '%';
    if (Math.abs(d) < (row.kind === 'pts' ? 2 : 3)) return `<span class="muted">${signed(d)}${unit}</span>`;
    const good = better === 'none' ? null : (better === 'up' ? d > 0 : d < 0);
    const color = good === null ? COLOR.neu : good ? COLOR.pos : COLOR.neg;
    return `<span style="color:${color};font-weight:600">${d > 0 ? '▲' : '▼'} ${signed(d)}${unit}</span>`;
};
/** Volume bars with a daily net-sentiment line (−100..+100) over them. */
const sentimentTrendSvg = (daily) => {
    const days = arr(daily);
    if (days.length < 3) return '';
    const W = 700; const H = 160; const padL = 30; const padR = 30; const padB = 18; const padT = 10;
    const max = Math.max(1, ...days.map((d) => d.n));
    const bw = (W - padL - padR) / days.length;
    const plotH = H - padB - padT;
    const bars = days.map((d, i) => {
        const h = (plotH * d.n) / max;
        return `<rect x="${(padL + i * bw + 1).toFixed(1)}" y="${(H - padB - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="#e2e8f0"/>`;
    }).join('');
    const yNet = (v) => padT + plotH * (1 - (v + 100) / 200);
    const pts = days.map((d, i) => (d.pub_net === null || d.pub_net === undefined ? null
        : [padL + i * bw + bw / 2, yNet(d.pub_net)]));
    let path = ''; let pen = false;
    for (const p of pts) {
        if (!p) { pen = false; continue; }
        path += `${pen ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)} `; pen = true;
    }
    const dots = pts.filter(Boolean).map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.2" fill="#4f46e5"/>`).join('');
    const step = Math.max(1, Math.ceil(days.length / 8));
    const labels = days.map((d, i) => (i % step === 0
        ? `<text x="${(padL + i * bw + bw / 2).toFixed(1)}" y="${H - 4}" font-size="8.5" text-anchor="middle" fill="#6b7280">${esc(fmtDay(d.day))}</text>` : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" class="chart" role="img" aria-label="Daily net sentiment">
<line x1="${padL}" y1="${yNet(0).toFixed(1)}" x2="${W - padR}" y2="${yNet(0).toFixed(1)}" stroke="#94a3b8" stroke-dasharray="3 3"/>
${bars}<path d="${path}" fill="none" stroke="#4f46e5" stroke-width="1.6"/>${dots}${labels}
<text x="${W - padR + 4}" y="${(padT + 4).toFixed(1)}" font-size="8.5" fill="#4f46e5">+100</text>
<text x="${W - padR + 4}" y="${(yNet(0) + 3).toFixed(1)}" font-size="8.5" fill="#4f46e5">0</text>
<text x="${W - padR + 4}" y="${(H - padB).toFixed(1)}" font-size="8.5" fill="#4f46e5">−100</text>
<text x="${padL - 4}" y="${(padT + 4).toFixed(1)}" font-size="8.5" text-anchor="end" fill="#6b7280">${max}</text></svg>
<div class="legend"><span><i style="background:#e2e8f0"></i>Mentions per day</span><span><i style="background:#4f46e5"></i>Net sentiment (public), days with 5+ posts that took a side</span></div>`;
};

/* ── stylesheet (company brief design) ─────────────────────────────────── */
const BLUE = '#2563eb';
const NAVY = '#111827';
const CSS = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html{margin:0;padding:0;background:#fff}
/* transparent so the watermark behind shows */
body{margin:0;padding:0;background:transparent;font-family:'Inter','Noto Sans Telugu','Noto Sans Devanagari','Segoe UI',Arial,sans-serif;
     color:#1f2937;font-size:10.2px;line-height:1.48;font-feature-settings:'calt' 0,'case' 0}
/* Plain glyphs only. Inter's tabular figures ('tnum') and contextual forms
   ('calt': the colon in 15:23, the hyphen in AI-First, a bracket before a
   capital, the plus in +51) print as glyphs with no text mapping, so text
   extractors (and AI reviewers reading the PDF) lost digits and punctuation. */
/* Pre-faded tile: no CSS opacity/filter, which made Chrome rasterise the whole
   page layer (blurry, ~9 MB PDFs) and could print over text. */
.wm{position:fixed;inset:-20mm;z-index:-1;
    background-image:url("${BCSS_WATERMARK}");background-size:48px 45px;background-repeat:repeat}
.wrap{max-width:980px;margin:0 auto}
b{font-weight:700}
p{margin:0 0 5px}

.src{background:#eef3fb;border-left:3px solid ${BLUE};padding:6px 10px;font-size:9.4px;color:#374151;margin-bottom:12px}
.src i{color:#94a3b8;font-style:normal;margin:0 7px}
.hero{display:grid;grid-template-columns:1fr auto auto;gap:16px;align-items:start;margin:2px 0 10px}
.hero h1{font-size:32px;line-height:1.05;font-weight:800;color:${NAVY};margin:0 0 6px;letter-spacing:-.5px}
.hsub{font-size:16px;color:${BLUE}}
.hsub i{color:#94a3b8;font-style:normal;margin:0 8px}
.hp{text-align:right;padding:4px 16px 0 0;border-right:1px solid #e5e7eb}
.cap{font-size:9px;letter-spacing:.6px;text-transform:uppercase;color:#6b7280}
.per{font-size:18px;font-weight:800;color:${NAVY};margin:2px 0;white-space:nowrap}
.pn{font-size:9px;color:#6b7280}
.brand{text-align:center}
.brand img{height:42px;display:block;margin:0 auto 2px}
.bn{font-weight:800;font-size:11px;color:${NAVY};white-space:nowrap}
.bt{font-size:8.5px;color:${BLUE}}.bt span{color:#ea580c}
.about{background:#e9f0fb;border:1px solid #c7d7f2;border-radius:6px;padding:9px 12px;margin:8px 0 8px;font-size:10px}
.about>b:first-child{color:${BLUE}}
.org{font-size:9.4px;color:#4b5563;margin:0 0 6px}
.note{background:#eef3fb;border-left:3px solid ${BLUE};padding:7px 11px;margin:8px 0;font-size:9.8px;break-inside:avoid}
.para{font-size:10.8px;line-height:1.5;margin:0 0 5px;color:#1f2937}

h2{display:flex;justify-content:space-between;align-items:baseline;margin:12px 0 6px;font-size:13.5px;font-weight:800;color:${NAVY};
   break-after:avoid;page-break-after:avoid}
h2 span{border-left:4px solid ${BLUE};padding-left:8px}
h2 em{font-style:normal;font-weight:400;font-size:9.3px;color:#6b7280}
h3{font-size:10.8px;font-weight:700;color:#374151;margin:10px 0 4px}
.sec{break-inside:auto}

.cards{display:grid;border:1px solid #dbe3ef;margin:2px 0 8px;break-inside:avoid;background:rgba(255,255,255,.85)}
.cards.c2{grid-template-columns:repeat(2,1fr)}.cards.c3{grid-template-columns:repeat(3,1fr)}.cards.c4{grid-template-columns:repeat(4,1fr)}
.cards .cd{padding:7px 12px;border-right:1px solid #dbe3ef}.cards .cd:last-child{border-right:0}
.cl{font-size:9.6px;color:#374151}
.cv{font-size:25px;font-weight:800;color:${NAVY};line-height:1.15;margin:3px 0 2px}
.cv.sm{font-size:18px;margin:7px 0 5px}
.cr{font-size:9.3px;font-weight:600}.cr.good{color:#15803d}.cr.bad{color:#dc2626}.cr.flat{color:#6b7280}
.cg{font-size:8.8px;color:#6b7280}

table{width:100%;border-collapse:collapse;font-size:9.7px;margin-top:3px;background:rgba(255,255,255,.85)}
th{background:#e8eef8;text-align:left;font-size:8.8px;font-weight:700;color:#374151;padding:4px 7px;vertical-align:bottom}
td{padding:4px 7px;border-bottom:1px solid #e5e7eb;vertical-align:top;line-height:1.38;overflow-wrap:anywhere}
tr{break-inside:avoid;page-break-inside:avoid}
td.num,th.num{text-align:right;white-space:nowrap}
.muted{color:#9ca3af}
.small{font-size:9px;color:#6b7280}
.chip{display:inline-block;padding:0 6px;border-radius:4px;font-size:8.8px;font-weight:600;white-space:nowrap}
.chip-pos{background:#dcfce7;color:#166534}.chip-neg{background:#fee2e2;color:#991b1b}.chip-neu{background:#f1f5f9;color:#475569}
.sev{display:inline-block;padding:0 6px;border-radius:4px;font-size:8.8px;font-weight:700;white-space:nowrap}
.sev-high{background:#fee2e2;color:#991b1b}.sev-medium{background:#fef3c7;color:#92400e}.sev-low{background:#e0f2fe;color:#075985}

.status{display:inline-block;padding:1px 10px;border-radius:999px;font-weight:700;font-size:9.6px;color:#fff;vertical-align:1px}
.st-stable{background:#15803d}.st-rising{background:#b45309}.st-critical{background:#b91c1c}
.decide{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;align-items:baseline;border:1px solid #dbe3ef;border-radius:6px;
        padding:8px 12px;margin:6px 0 4px;background:rgba(255,255,255,.85);break-inside:avoid}
.decide .k{font-size:9px;letter-spacing:.5px;text-transform:uppercase;color:#6b7280;font-weight:600}
.sowhat{font-size:9.8px;color:#374151;background:#eef3fb;border-left:3px solid ${BLUE};padding:5px 9px;margin-top:6px;break-inside:avoid}
.chart{display:block;margin-top:4px;background:rgba(255,255,255,.7)}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:8.6px;color:#6b7280;margin-top:2px}
.legend i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
.card{border:1px solid #dbe3ef;border-radius:6px;padding:7px 9px;break-inside:avoid;background:rgba(255,255,255,.85)}
.card h4{margin:0 0 4px;font-size:8.8px;text-transform:uppercase;letter-spacing:.06em;color:${BLUE}}
.card ol{margin:0;padding-left:15px}.card li{margin:0 0 2px;font-size:9.6px}
.bars .bar{display:grid;grid-template-columns:78px 1fr 92px;align-items:center;gap:6px;margin:3px 0;font-size:9.6px}
.bars .bt{background:#e8eef8;border-radius:2px;height:10px;overflow:hidden}
.bars .bt i{display:block;height:100%;background:${BLUE}}
.bars .bv{text-align:right;color:#374151;font-weight:700}
ul.tight{margin:2px 0 0;padding-left:16px}ul.tight li{margin:0 0 3px}
.ex{font-size:9.2px;color:#4b5563}
.log table{font-size:8.3px}.log td{padding:2px 5px;line-height:1.3}.log th{padding:3px 5px}.log .ex{font-size:8.1px}.log .sev{font-size:7.8px}
.pb{break-before:page;page-break-before:always;height:0}
/* executive brief: page one and the story sections */
.glance{border:1px solid #c7d7f2;border-left:5px solid ${BLUE};background:rgba(255,255,255,.94);border-radius:6px;padding:9px 13px;margin:4px 0 9px;break-inside:avoid}
.glance .v{font-size:14.5px;line-height:1.35;font-weight:600;color:${NAVY};margin:0 0 5px}
.glance ul{margin:0;padding-left:16px}.glance li{font-size:10.3px;margin:0 0 3px}
.w3{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin:0 0 6px}
.w3 .wc{border:1px solid #dbe3ef;border-top:4px solid #94a3b8;border-radius:6px;padding:7px 10px;background:rgba(255,255,255,.94);break-inside:avoid}
.w3 .wc h4{margin:0 0 5px;font-size:9.4px;text-transform:uppercase;letter-spacing:.06em}
.w3 .ok{border-top-color:#15803d}.w3 .ok h4{color:#15803d}
.w3 .bad{border-top-color:#b91c1c}.w3 .bad h4{color:#b91c1c}
.w3 .next{border-top-color:#b45309}.w3 .next h4{color:#b45309}
.w3 ul{margin:0;padding-left:14px}.w3 li{font-size:9.5px;margin:0 0 4px;line-height:1.42}
ol.dec{margin:2px 0 6px;padding-left:20px}ol.dec li{font-size:10.3px;margin:0 0 5px;line-height:1.45}
.lead{font-size:10.9px;line-height:1.5;margin:0 0 6px;color:${NAVY}}
.q{border-left:3px solid #cbd5e1;background:rgba(248,250,252,.96);padding:5px 9px;margin:5px 0;break-inside:avoid}
.q .qt{font-size:10px;line-height:1.55;color:#111827}
.q .qm{font-size:8.6px;color:#6b7280;margin-top:2px}
.gcard{border:1px solid #dbe3ef;border-radius:6px;padding:8px 11px;margin:0 0 8px;background:rgba(255,255,255,.94)}
.gcard .gh{display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:4px;font-size:11.3px;color:${NAVY}}
.gcard p{margin:0 0 3px}
.sev-check{background:#fef3c7;color:#92400e}
table.ra td{font-size:9.4px}table.ra td:last-child,table.ra th:last-child{white-space:nowrap}
table.opp td:nth-child(3),table.opp th:nth-child(3){text-align:right;white-space:nowrap}table.opp td:last-child{width:120px}
h3{break-after:avoid;page-break-after:avoid}
.no-print{display:flex;gap:10px;margin-bottom:12px}
.no-print button{padding:8px 16px;border:1px solid #e5e7eb;border-radius:8px;cursor:pointer;font-weight:600;font-size:12px;background:#fff}
.no-print .primary{background:#111827;color:#fff;border-color:#111827}
@media screen{body{padding:28px 34px}}
@media print{.no-print{display:none!important}}
`;

// Fonts are embedded by the PDF renderer (backend utils/pdfFonts), not fetched.

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<title>${esc(title)}</title><style>${CSS}</style></head>
<body><div class="wm"></div><div class="wrap">
<div class="no-print"><button class="primary" onclick="window.print()">Print / Save as PDF</button><button onclick="window.close()">Close</button></div>
${body}
</div></body></html>`;

/* ── company design blocks ───────────────────────────────────────────── */
const sourceStrip = (data) => {
    const w = data?.window || {};
    const social = arr(data?.platforms).map((p) => p.name);
    return `<div class="src"><b>Source:</b> public social media${social.length ? ` (${esc(social.join(', '))})` : ''}${data?.news ? ' and news intelligence' : ''}`
        + `<i>|</i>${esc(data?.state || '')}<i>|</i>${esc(fmtDate(w.from))} to ${esc(fmtDate(w.to))}`
        + '<i>|</i>Not government, survey or polling data</div>';
};
const hero = (title, subtitle, data) => {
    const w = data?.window || {};
    const prevTo = w.from ? new Date(new Date(w.from).getTime() - 1) : null;
    return `<div class="hero">
<div><h1>${esc(title)}</h1><div class="hsub">${subtitle.filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('<i>|</i>')}</div></div>
<div class="hp"><div class="cap">Reporting period</div><div class="per">${esc(fmtShort(w.from))} – ${esc(fmtShort(w.to))}</div>
${w.prev_from && prevTo ? `<div class="pn">vs ${esc(fmtShort(w.prev_from))} – ${esc(fmtShort(prevTo))}</div>` : ''}</div>
<div class="brand"><img src="${BCSS_MARK}" alt=""><div class="bn">JSP Political Watch</div></div>
</div>`;
};
const aboutBox = (data, subjectText) => {
    const t = data?.totals || {};
    const w = data?.window || {};
    const k = arr(data?.platforms).length;
    return `<div class="about"><b>About JSP Political Watch and this report.</b> JSP Political Watch is a political intelligence platform.
It monitors public social media, classifies stance, emotion and issues, benchmarks leaders against peers and flags emerging risks. This report applies SAGA to <b>${n(t.mentions)}</b> social media posts ${subjectText}
${k ? `on ${k} platform${k === 1 ? '' : 's'}` : ''}${data?.news ? ` and <b>${n(data.news.n)}</b> news headlines` : ''}, ${esc(fmtDate(w.from))} to ${esc(fmtDate(w.to))} (India time). It uses no government, survey or polling data; social media over-represents the most vocal, so findings are indicators to validate on the ground.</div>`;
};
/** Indicator cards: { label, value, delta, better: 'up'|'down'|'none', unit: 'pts'|'%', note } */
const indicatorCards = (items) => {
    const list = arr(items).filter((c) => c && c.value !== null && c.value !== undefined && c.value !== '—');
    if (!list.length) return '';
    const line = (c) => {
        if (c.delta === null || c.delta === undefined) return c.note ? `<div class="cg">${esc(c.note)}</div>` : '';
        const flat = Math.abs(c.delta) < (c.unit === 'pts' ? 2 : 3);
        const good = c.better === 'none' ? null : (c.better === 'up' ? c.delta > 0 : c.delta < 0);
        const cls = flat || good === null ? 'flat' : good ? 'good' : 'bad';
        return `<div class="cr ${cls}">${flat ? '→' : c.delta > 0 ? '▲' : '▼'} ${signed(c.delta)}${c.unit === 'pts' ? ' pts' : '%'} vs previous</div>`
            + (c.note ? `<div class="cg">${esc(c.note)}</div>` : '');
    };
    return `<div class="cards c${Math.min(4, list.length)}">${list.slice(0, 4).map((c) => `<div class="cd"><div class="cl">${esc(c.label)}</div>
<div class="cv${String(c.value).length > 8 ? ' sm' : ''}">${esc(c.value)}</div>${line(c)}</div>`).join('')}</div>`;
};

/* ── shared derivations ───────────────────────────────────────────────── */
/** Why statewide collection volume differs between the periods — measured, not assumed. */
const collectionCause = (data) => {
    const c = data?.collection || {};
    const plats = arr(c.by_platform).filter((p) => p.prev || p.cur);
    const drop = plats.filter((p) => p.prev > p.cur).sort((a, b) => (b.prev - b.cur) - (a.prev - a.cur))[0];
    const totalDrop = (c.prev || 0) - (c.cur || 0);
    const parts = [`${n(c.prev)} posts were collected statewide in the previous period (about ${n(c.per_day_prev)} a day) against ${n(c.cur)} in this one (about ${n(c.per_day_cur)} a day).`];
    if (drop && totalDrop > 0) {
        const share = Math.round((100 * (drop.prev - drop.cur)) / totalDrop);
        parts.push(`${esc(drop.name)} accounts for ${share}% of the fall (${n(drop.prev)} → ${n(drop.cur)} posts)`
            + `${plats.filter((p) => p !== drop).length ? `; ${plats.filter((p) => p !== drop).map((p) => `${esc(p.name)} ${n(p.prev)} → ${n(p.cur)}`).join(', ')}` : ''}.`);
    }
    parts.push('The difference comes from platform coverage, so it does not measure a change in public activity.');
    return parts.join(' ');
};

/** Who the report is prepared for. */
const preparedFor = (data) => {
    const s = data?.subject;
    if (s && /chief minister/i.test(s.role || '') && !/deputy|former/i.test(s.role || '')) {
        return `Chief Minister's Office (CMO), Government of ${data?.state || ''}`.trim();
    }
    if (s) return `Office of ${s.name}`;
    return `${data?.party ? `${data.party} ` : ''}${data?.state || ''} leadership`.trim();
};

/** How to read the numbers — what net sentiment means, and whether periods compare. */
const howToRead = (data) => {
    const nc = arr(data?.scorecard).some((r) => r.not_comparable);
    return `<div class="note"><b>How to read the numbers.</b> Net sentiment runs from −100 (all critical) to +100 (all supportive) over public posts
that took a side; party, official, opposition and media accounts are publicity and are counted separately.${nc
        ? ` Volumes are not compared with the previous period because collection changed between them: ${collectionCause(data)} Ratios and shares are compared.`
        : ''}</div>`;
};

/** Headline indicator cards from the scorecard. */
const headline = (data) => {
    const sc = arr(data?.scorecard);
    const get = (k) => sc.find((r) => r.key === k);
    const m = get('mentions'); const net = get('net'); const neg = get('negative'); const sov = get('sov');
    const w = data?.window || {};
    const prevTo = w.from ? new Date(new Date(w.from).getTime() - 1) : null;
    const cards = indicatorCards([
        m && { label: 'Mentions analysed', value: n(m.cur), delta: m.not_comparable ? null : m.delta, unit: '%', better: 'none',
            note: m.not_comparable ? 'previous period not comparable' : null },
        net && net.cur !== null && { label: 'Net sentiment (public)', value: signed(net.cur), delta: net.delta, unit: 'pts', better: 'up',
            note: net.count ? `from ${n(net.count.n)} posts that took a side` : null },
        neg && neg.cur !== null && { label: 'Negative share (public)', value: pctTxt(neg.cur), delta: neg.delta, unit: 'pts', better: 'down',
            note: neg.count ? `${n(neg.count.n)} of ${n(neg.count.total)} posts that took a side` : null },
        sov && sov.cur !== null && { label: data?.subject ? 'Share of voice vs peers' : 'Share of voice, government side', value: pctTxt(sov.cur), delta: sov.delta, unit: 'pts', better: 'up',
            note: sov.count ? (data?.subject ? `${n(sov.count.n)} of ${n(sov.count.total)} mentions of him and his peers` : `${n(sov.count.n)} of ${n(sov.count.total)} posts naming either side`) : null },
    ]);
    return cards ? `<h2><span>Headline indicators</span>${w.prev_from && prevTo ? `<em>vs ${esc(fmtDate(w.prev_from))} – ${esc(fmtDate(prevTo))}</em>` : ''}</h2>${cards}` : '';
};

/* ═══════════════════════════ EXECUTIVE BRIEF ═══════════════════════════ */
/*
 * The Deputy CM perception brief: landscape slides in the layout the client
 * approved (navy title band, cards, one implication bar per page).
 *
 *   1 cover: mood gauge, key findings, decisions, headline tiles
 *   2 method   3 who drives   4 who criticises   5 comparison   6 issues
 *   7 deep dives   8 home ground   9 district map   10 timeline   11 actions
 *   annex: evidence log of classifier-flagged posts (optional)
 *
 * Every number, name and headline comes from the payload
 * (services/politicalReportService): posts, the issue grouping, the news
 * watch (offline developments from headlines) and the home constituency.
 * Nothing is typed in by hand, so the brief can be rebuilt every month.
 * Comparisons with the previous period use ratios only; volumes changed
 * with collection.
 */
const D = { navy: '#0f2742', gold: '#b8862b', green: '#2e7d4f', red: '#c0392b', salmon: '#e0938a', teal: '#1d7f7a',
    slate: '#64748b', line: '#d7dde6', grey: '#a8b3c4', light: '#f3f5f8', lgreen: '#cfe7d8', lred: '#f3d0cc', amber: '#b45309' };
/* Map buckets: the dashboard's district scale (components/geographic/sentimentScale MOOD_LEGEND). */
const MOOD = [[60, '#16a34a', '+60 to +100'], [20, '#84cc16', '+20 to +59'], [-19, '#eab308', '−19 to +19'], [-59, '#f97316', '−59 to −20'], [-100, '#dc2626', '−100 to −60']];
const moodColor = (v) => (v === null || v === undefined ? '#e2e8f0' : (MOOD.find(([lo]) => v >= lo) || MOOD[MOOD.length - 1])[1]);
const dm = (d) => fmtDate(d).replace(/ \d{4}$/, '');
const clipT = (s, k) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > k ? `${t.slice(0, k - 1).trimEnd()}…` : t; };
// Lower-case the first letter for use mid-sentence, but not in an initialism ("D.Ed", "DA").
const lc1 = (s) => (s && !/^[A-Z][A-Z.]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** Issue name inside a sentence: theme issues read as phrases, classifier topics keep their names. */
const inSent = (x) => (x && x.kind === 'topic' ? x.issue : lc1(x?.issue));
const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const addDays = (iso, k) => dm(new Date(new Date(iso).getTime() + k * 86400000));
const pct1 = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const ratioTxt = (a, b) => { if (!b) return null; const r = a / b; return r >= 9.95 ? `${Math.round(r)} to 1` : `${Math.round(r * 10) / 10} to 1`; };
const rangeTxt = (a, b) => (a === b ? fmtDay(a) : `${fmtDay(a)}–${fmtDay(b)}`);
const chip = (txt, kind) => `<span class="chip ${kind}">${esc(txt)}</span>`;

/* ── deck building blocks ─────────────────────────────────────────────── */
const DECK_CSS = `
@page{size:297mm 210mm;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Inter','Noto Sans Telugu','Noto Sans Devanagari',Arial,sans-serif;color:#1e293b;font-size:10px;line-height:1.4;font-feature-settings:'calt' 0,'case' 0}
/* Laid out at 243.4 × 172.1 mm and zoomed 1.22× to fill A4 landscape: the type reads at slide size. */
.pg{width:243.4mm;height:172.1mm;zoom:1.22;padding:7mm 10.5mm 0;position:relative;overflow:hidden;break-after:page;page-break-after:always}
.pg.flow{height:auto;min-height:210mm;overflow:visible;padding-bottom:16mm}
.pg:last-child{break-after:auto;page-break-after:auto}
.brandmark{position:absolute;top:5.5mm;right:10.5mm;display:flex;align-items:center;gap:6px;font-size:8px;font-weight:700;color:${D.navy}}
.brandmark img{height:24px}
.brandmark small{display:block;font-size:6.5px;font-weight:600;color:${D.gold}}
.kick{font-size:8.5px;letter-spacing:.2em;font-weight:700;color:${D.gold};text-transform:uppercase;border-left:3px solid ${D.gold};padding-left:7px;line-height:1.2}
h1{font-size:21px;font-weight:800;color:${D.navy};margin:5px 0 2px;line-height:1.15;letter-spacing:-.2px}
.sub{font-size:10.5px;color:${D.slate};margin:0 0 7px}
.g{display:grid;gap:8px}
.card{border:1px solid ${D.line};border-radius:4px;padding:9px 11px;background:#fff;break-inside:avoid}
.card h3{font-size:12px;font-weight:800;color:${D.navy};margin:0}
.card .cs{font-size:9px;color:${D.slate};margin:1px 0 6px}
.card.warm{background:#fdf7ee;border-color:#ecd9b5}
.imp{position:absolute;left:10.5mm;right:10.5mm;bottom:10.5mm;background:${D.navy};color:#fff;border-left:4px solid ${D.gold};padding:7px 13px;font-size:10px;line-height:1.45;display:flex;gap:13px;align-items:flex-start}
.imp b{color:#e0b456;letter-spacing:.16em;font-size:8.5px;white-space:nowrap;padding-top:1px}
.foot{position:absolute;left:10.5mm;right:10.5mm;bottom:4mm;border-top:1px solid ${D.line};padding-top:3px;font-size:7.5px;color:#94a3b8;display:flex;justify-content:space-between}
.chip{display:inline-block;font-size:7.5px;font-weight:700;letter-spacing:.06em;padding:1px 6px;border-radius:3px;text-transform:uppercase;white-space:nowrap}
.chip.red{background:#fbe3e0;color:#a52a1f}.chip.amber{background:#fbefd8;color:#8a5a00}.chip.green{background:#dff0e5;color:#1f6b40}
.chip.grey{background:#e9edf3;color:#475569}.chip.violet{background:#eee5f5;color:#6b3f91}.chip.blue{background:#e3e9f5;color:#2f4b7c}
.hb{display:grid;grid-template-columns:var(--lw,110px) 1fr;align-items:center;gap:6px;margin:3px 0;font-size:9px}
.hb .tr{position:relative;height:12px}
.hb .tr i{position:absolute;left:0;top:0;bottom:0;border-radius:2px}
.hb .tr span{position:absolute;top:0;font-size:8.5px;font-weight:700;color:#1e293b;white-space:nowrap;line-height:12px}
.num{font-weight:800;color:${D.navy}}
.big{font-size:30px;font-weight:800;line-height:1.05;color:${D.navy}}
.lbl{font-size:9px;color:${D.slate}}
.small{font-size:8.5px;color:${D.slate}}
.hi{font-size:9.5px;line-height:1.45;margin:0 0 4px}
ol.kf{list-style:none;margin:0;padding:0}ol.kf li{display:grid;grid-template-columns:18px 1fr;gap:7px;margin:0 0 6px;font-size:9.6px;line-height:1.42}
ol.kf li em{font-style:normal;background:${D.navy};color:#fff;font-weight:700;font-size:9px;border-radius:2px;text-align:center;height:16px;line-height:16px}
.dec{border-left:3px solid ${D.gold};padding:3px 0 3px 9px;margin:0 0 7px;font-size:10px;line-height:1.45}
.dec .o{display:block;font-size:8.5px;color:${D.slate};margin-top:2px}
table.t{width:100%;border-collapse:collapse;font-size:9px}
table.t th{background:${D.navy};color:#fff;text-align:left;padding:5px 7px;font-size:8.5px}
table.t td{padding:5px 7px;border-bottom:1px solid ${D.line};vertical-align:top}
table.t tr{break-inside:avoid}
.q{font-size:9px;line-height:1.5;color:#334155;border-left:2px solid ${D.line};padding-left:7px;margin:3px 0}
.kv{display:grid;grid-template-columns:70px 1fr;gap:3px 8px;font-size:9px;border-top:1px solid ${D.line};padding-top:4px;margin-top:4px}
.kv dt{font-weight:700;font-size:7.5px;letter-spacing:.08em;color:${D.slate};text-transform:uppercase;padding-top:1px}
.kv dd{margin:0;line-height:1.42}
.legend{display:flex;flex-wrap:wrap;gap:10px;font-size:8px;color:${D.slate};margin-top:4px}
.legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.log table{font-size:7.8px}.log td{padding:3px 5px}
`;

const deckFoot = (data, i) => {
    const s = data?.subject; const w = data?.window || {};
    return `<div class="foot"><span>Deputy CM Brief · ${esc(s ? `Shri ${s.name}` : data?.state || '')} · ${esc(dm(w.from))} – ${esc(fmtDate(w.to))} · Confidential · ${esc(reportIdOf(data, 'EB'))}</span><span>JSP Political Watch · ${i}</span></div>`;
};
const BRANDMARK = `<div class="brandmark"><img src="${BCSS_MARK}" alt=""/><span>JSP Political Watch</span></div>`;
const slide = (data, i, { kick, title, sub, body, imp, flow }) => `<section class="pg${flow ? ' flow' : ''}">${kick ? BRANDMARK : ''}
${kick ? `<div class="kick">${esc(kick)}</div>` : ''}${title ? `<h1>${title}</h1>` : ''}${sub ? `<div class="sub">${sub}</div>` : ''}
${body}
${imp ? `<div class="imp"><b>IMPLICATION</b><span>${imp}</span></div>` : ''}${flow ? '' : deckFoot(data, i)}</section>`;

/** Horizontal bars: rows [{ label, v, color, txt }], scaled to max. */
const hbars = (rows, { max, lw = 110 } = {}) => {
    const list = arr(rows).filter((r) => r && r.v !== null && r.v !== undefined);
    const m = max || Math.max(1, ...list.map((r) => r.v));
    return list.map((r) => {
        const w = Math.max(0.8, (62 * r.v) / m);
        return `<div class="hb" style="--lw:${lw}px"><span>${r.label}</span><span class="tr"><i style="width:${w}%;background:${r.color || D.navy};${r.faded ? 'opacity:.45' : ''}"></i><span style="left:calc(${w}% + 5px)">${r.txt ?? n(r.v)}</span></span></div>`;
    }).join('');
};
/** A 100% stacked bar: parts [{ label, v, color }]. */
const stackBar = (parts, h = 30, showLabels = true) => {
    const list = arr(parts).filter((p) => p.v > 0); const tot = list.reduce((a, p) => a + p.v, 0) || 1;
    return `<div style="display:flex;height:${h}px;gap:2px;border-radius:3px;overflow:hidden">${list.map((p) => {
        const w = (100 * p.v) / tot;
        return `<div style="width:${w}%;background:${p.color};color:#fff;padding:3px 6px;font-size:8px;line-height:1.25;overflow:hidden;white-space:nowrap">${showLabels && w > 9 ? `<b style="font-size:10.5px">${Math.round(w)}%</b><br/>${esc(p.label)} · ${n(p.v)}` : ''}</div>`;
    }).join('')}</div>`;
};
/** Gauge −100..+100 with the previous value as a dashed tick. */
const gauge = (v, prev) => {
    const cx = 110; const cy = 100; const r = 78;
    const pt = (val, rr = r) => { const a = Math.PI * (1 - (val + 100) / 200); return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)]; };
    const arc = (a, b, color, w = 16) => { const [x1, y1] = pt(a); const [x2, y2] = pt(b); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${color}" stroke-width="${w}" fill="none"/>`; };
    const val = Math.max(-100, Math.min(100, v ?? 0));
    const [nx, ny] = pt(val, r - 22);
    const tick = prev === null || prev === undefined ? '' : (() => { const [a1, b1] = pt(prev, r - 11); const [a2, b2] = pt(prev, r + 11); return `<line x1="${a1.toFixed(1)}" y1="${b1.toFixed(1)}" x2="${a2.toFixed(1)}" y2="${b2.toFixed(1)}" stroke="${D.navy}" stroke-width="1.6" stroke-dasharray="2 2"/>`; })();
    return `<svg viewBox="0 0 220 122" width="100%" style="max-width:250px;display:block;margin:0 auto">
${arc(-100, -20, D.lred)}${arc(-20, 20, '#e5e7eb')}${arc(20, 100, D.lgreen)}${val > 20 ? arc(20, val, D.green) : val < -20 ? arc(val, -20, D.red) : ''}${tick}
<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${D.navy}" stroke-width="2.6"/><circle cx="${cx}" cy="${cy}" r="5" fill="${D.navy}"/>
<text x="${cx}" y="${cy - 30}" text-anchor="middle" font-size="24" font-weight="800" fill="${D.navy}">${signed(v)}</text>
<text x="18" y="118" font-size="7" fill="${D.slate}">−100</text><text x="202" y="118" font-size="7" text-anchor="end" fill="${D.slate}">+100</text>
${prev !== null && prev !== undefined ? `<text x="${cx}" y="118" text-anchor="middle" font-size="7" fill="${D.slate}">dashed tick = last month ${signed(prev)}</text>` : ''}</svg>`;
};
/** Two-point slope: previous → current. */
const slope = (title, a, b, better, fmt) => {
    if (a === null || a === undefined || b === null || b === undefined) return '';
    const good = better === 'up' ? b >= a : b <= a; const c = good ? D.green : D.red;
    const lo = Math.min(a, b); const hi = Math.max(a, b); const span = hi - lo || 1;
    const y = (v) => 18 + 44 * (1 - (v - lo) / span);
    return `<div><div style="font-size:9.5px;font-weight:700;color:${D.navy}">${esc(title)}</div><svg viewBox="0 0 230 86" width="100%"><line x1="40" y1="${y(a)}" x2="180" y2="${y(b)}" stroke="${c}" stroke-width="2.6"/>
<circle cx="40" cy="${y(a)}" r="5" fill="#fff" stroke="${D.grey}" stroke-width="2"/><circle cx="180" cy="${y(b)}" r="5.5" fill="${c}"/>
<text x="31" y="${y(a) + 3}" font-size="9" text-anchor="end" fill="${D.slate}">${esc(fmt(a))}</text><text x="190" y="${y(b) + 4}" font-size="12" font-weight="800" fill="${c}">${esc(fmt(b))}</text>
<text x="40" y="83" font-size="7.5" text-anchor="middle" fill="${D.slate}">last month</text><text x="180" y="83" font-size="7.5" text-anchor="middle" fill="${D.slate}">this month</text></svg></div>`;
};
/** Weekly public mood: this period (solid) against the previous one (dashed). */
const weekLines = (trend) => {
    const cur = arr(trend?.cur); const prev = arr(trend?.prev); if (cur.length < 2) return '';
    const W = 420; const H = 150; const L = 30; const R = 54; const T = 12; const B = 26;
    const vals = [...cur, ...prev].map((x) => x.net).filter((x) => x !== null);
    const lo = Math.min(0, Math.floor(Math.min(...vals) / 20) * 20); const hi = 100;
    const x = (i) => L + ((W - L - R) * i) / (cur.length - 1);
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const path = (list) => list.map((p, i) => (p.net === null ? null : `${x(i).toFixed(1)},${y(p.net).toFixed(1)}`)).filter(Boolean).join(' ');
    const grid = []; for (let g = lo; g <= hi; g += 20) grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" stroke="${g === 0 ? '#94a3b8' : '#eef1f5'}"/><text x="${L - 5}" y="${y(g) + 3}" font-size="7.5" text-anchor="end" fill="${D.slate}">${signed(g)}</text>`);
    const lastC = cur[cur.length - 1]; const lastP = prev[prev.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" width="100%">${grid.join('')}
<polyline points="${path(prev)}" fill="none" stroke="${D.grey}" stroke-width="2" stroke-dasharray="4 3"/>
<polyline points="${path(cur)}" fill="none" stroke="${D.navy}" stroke-width="2.6"/>
${cur.map((p, i) => (p.net === null ? '' : `<circle cx="${x(i)}" cy="${y(p.net)}" r="3.6" fill="${D.navy}"/><text x="${i === 0 ? x(i) + 5 : i === cur.length - 1 ? x(i) - 5 : x(i)}" y="${i === cur.length - 1 && lastP?.net !== null && lastP?.net !== undefined && lastP.net >= p.net && lastP.net - p.net < 15 ? y(p.net) + 15 : y(p.net) - 7}" font-size="8.5" font-weight="700" text-anchor="${i === 0 ? 'start' : i === cur.length - 1 ? 'end' : 'middle'}" fill="${D.navy}">${signed(p.net)}</text>`)).join('')}
${(() => {
        const hasP = lastP?.net !== null && lastP?.net !== undefined; const hasC = lastC?.net !== null && lastC?.net !== undefined;
        let yp = hasP ? y(lastP.net) + 3 : 0; let yc = hasC ? y(lastC.net) + 3 : 0;
        if (hasP && hasC && Math.abs(yc - yp) < 11) {
            const mid = (yc + yp) / 2; const up = lastC.net >= lastP.net;
            yc = up ? mid - 5.5 : mid + 5.5; yp = up ? mid + 5.5 : mid - 5.5;
        }
        return `${hasP ? `<text x="${W - R + 6}" y="${yp.toFixed(1)}" font-size="8" fill="${D.slate}">last month</text>` : ''}${hasC ? `<text x="${W - R + 6}" y="${yc.toFixed(1)}" font-size="8" font-weight="700" fill="${D.navy}">this month</text>` : ''}`;
    })()}
${cur.map((p, i) => `<text x="${x(i)}" y="${H - 8}" font-size="7.5" text-anchor="middle" fill="${D.slate}">${esc(rangeTxt(p.from, p.to))}</text>`).join('')}</svg>`;
};
/** Small weekly sparkline. */
const spark = (vals, color = D.red, w = 90, h = 22) => {
    const v = arr(vals).map((x) => (x === null || x === undefined ? 0 : x)); if (v.length < 2) return '';
    const m = Math.max(1, ...v);
    const pts = v.map((a, i) => `${((w - 4) * i) / (v.length - 1) + 2},${(h - 3 - ((h - 6) * a) / m).toFixed(1)}`);
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="vertical-align:middle"><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8"/><circle cx="${pts[pts.length - 1].split(',')[0]}" cy="${pts[pts.length - 1].split(',')[1]}" r="2.4" fill="${color}"/></svg>`;
};
/** Choropleth of shapes [{ name, d, cx, cy }], fill from values by name. */
const choro = (map, shapes, valueOf, labelOf, { highlight, width } = {}) => {
    if (!map) return '';
    return `<svg viewBox="0 0 ${map.width} ${map.height}" width="${width || '100%'}" style="display:block;max-height:100%">${shapes.map((s) => {
        const v = valueOf(s.name);
        return `<path d="${s.d}" fill="${moodColor(v)}" stroke="${highlight === s.name ? D.navy : '#fff'}" stroke-width="${highlight === s.name ? 2.2 : 0.7}"/>`;
    }).join('')}${shapes.map((s) => { const l = labelOf(s.name); return l ? `<text x="${s.cx}" y="${s.cy}" font-size="${map.width > 260 ? 7 : 9}" font-weight="700" text-anchor="middle" fill="#0f172a" stroke="#fff" stroke-width="2.2" paint-order="stroke">${esc(l)}</text>` : ''; }).join('')}</svg>`;
};
const moodLegend = () => `<div class="legend">${MOOD.map(([, c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}<span><i style="background:#e2e8f0"></i>fewer than 5 took a side</span></div>`;

/* ── derivations shared across pages ──────────────────────────────────── */
const deckFacts = (data) => {
    const t = data?.totals || {}; const v = data?.visual || {}; const st = data?.story || {};
    const tr = arr(v.trend?.cur); const last = tr[tr.length - 1];
    const earlier = tr.slice(0, -1).map((x) => x.net).filter((x) => x !== null);
    const peakEarlier = earlier.length ? Math.max(...earlier) : null;
    const slide = data?.status === 'Rising concern' && last && last.net !== null && peakEarlier !== null && peakEarlier - last.net >= 20;
    const issues = arr(v.issues); const g0r = arr(st.grievances)[0] || null;
    const g0 = g0r ? { ...g0r, status: issues.find((x) => x.issue === g0r.issue)?.status, peak: issues.find((x) => x.issue === g0r.issue)?.peak } : null;
    const lastIssue = issues.slice().sort((a, b) => (b.weekly?.[b.weekly.length - 1] || 0) - (a.weekly?.[a.weekly.length - 1] || 0))[0] || null;
    const nw = arr(data?.news_watch); const work = nw.filter((x) => x.group === 'workforce'); const cal = nw.filter((x) => x.group === 'calendar');
    const linked = (issue) => work.filter((x) => x.issue === issue);
    const paddy = issues.find((x) => /paddy/i.test(x.issue)) || null;
    const rising = st.rising || null;
    const sided = tr.filter((x) => x.net !== null);
    const trough = sided.slice(0, -1).sort((a, b) => a.net - b.net)[0] || null;
    const dip = !slide && trough && last && last.net !== null && last.net - trough.net >= 10
        && Math.max(...sided.filter((x) => x.from < trough.from).map((x) => x.net), -101) - trough.net >= 10 ? trough : null;
    const dipIssue = dip ? issues.map((x) => ({ x, k: tr.indexOf(dip) })).map(({ x, k }) => ({ ...x, at: (x.weekly || [])[k] || 0 }))
        .sort((a, b) => b.at - a.at)[0] || null : null;
    return { t, v, st, tr, last, peakEarlier, slide, dip, dipIssue, issues, g0, lastIssue, nw, work, cal, linked, paddy, rising };
};

/**
 * Information note for the reader: the period, what it is compared with, when
 * the data was read (and whether the last day is a part day), and what the
 * action dates count from and are timed for.
 */
const dataNote = (data, F) => {
    const w = data?.window || {}; const asOf = data?.data_as_of || data?.generated_at;
    if (!w.from || !w.to) return '';
    const prevTo = new Date(new Date(w.from).getTime() - 1000);
    const istD = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
    const part = asOf && istD(asOf) === istD(w.to);
    const cal = arr(F?.cal).map((x) => x.label);
    return `This report covers ${fmtDate(w.from)} – ${fmtDate(w.to)} (${w.days} days, India time) and compares it with the ${w.days} days before (${fmtDate(w.prev_from)} – ${fmtDate(prevTo)}). `
        + `Posts and headlines are counted as collected up to ${fmtIst(asOf)}${part ? `, so ${fmtDay(istD(w.to))} is a part day` : ''}. `
        + `Dates in the action plan count from the report date, ${fmtDate(asOf)}${cal.length ? `, and are set ahead of what is coming up in the news: ${cal.join(' and ')}` : ''}.`;
};

/** Goodwill Index trend: one labelled point per period (oldest first). */
const gwLine = (periods, { w = 240, h = 74, color = '#1f3b63' } = {}) => {
    const list = arr(periods);
    const vals = list.map((p) => p.index).filter((x) => x !== null && x !== undefined);
    if (!vals.length) return '';
    const lo = Math.max(0, Math.min(...vals) - 14); const hi = Math.min(100, Math.max(...vals) + 10);
    const X = (i) => 34 + (i * (w - 68)) / Math.max(1, list.length - 1);
    const Y = (v) => h - 17 - ((h - 34) * (v - lo)) / Math.max(1, hi - lo);
    const line = list.map((p, i) => (p.index === null ? null : `${X(i).toFixed(1)},${Y(p.index).toFixed(1)}`)).filter(Boolean).join(' ');
    const last = list.length - 1;
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="display:block"><line x1="10" x2="${w - 10}" y1="${h - 15}" y2="${h - 15}" stroke="#e2e8f0"/>
<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2"/>
${list.map((p, i) => (p.index === null ? '' : `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.index).toFixed(1)}" r="${i === last ? 4.5 : 3.5}" fill="${i === last ? color : '#fff'}" stroke="${color}" stroke-width="2"/><text x="${X(i).toFixed(1)}" y="${(Y(p.index) - 8).toFixed(1)}" font-size="11" font-weight="800" text-anchor="middle" fill="${color}">${p.index}</text>`)).join('')}
${list.map((p, i) => `<text x="${X(i).toFixed(1)}" y="${h - 3}" font-size="8" text-anchor="middle" fill="#64748b">${esc(rangeTxt(p.from, p.to))}</text>`).join('')}</svg>`;
};
/** Month-on-month facts: exit rate against last month's, the dip against the same block last month, opposition moves. */
const cmpFacts = (data, F) => {
    const v = data?.visual || {}; const t = data?.totals || {};
    const prevB = arr(v.trend?.prev); const exitPrev = prevB.slice(-2).map((x) => x.net).filter((x) => x !== null && x !== undefined);
    const exitLo = exitPrev.length ? Math.min(...exitPrev) : null; const exitHi = exitPrev.length ? Math.max(...exitPrev) : null;
    const k = F.dip ? arr(v.trend?.cur).indexOf(F.dip) : -1;
    const sameBlockPrev = k >= 0 && prevB[k] && prevB[k].net !== null ? prevB[k].net : null;
    const peers = arr(v.bench).filter((b) => !b.self && b.net !== null && b.prev_net !== null && b.prev_net !== undefined)
        .map((b) => ({ name: String(b.name).split(' ').slice(-1)[0], full: b.name, d: b.net - b.prev_net, prev: b.prev_net, now: b.net }));
    const mv = t.public_net !== null && t.prev_public_net !== null && t.prev_public_net !== undefined ? t.public_net - t.prev_public_net : null;
    const allRose = peers.length > 0 && peers.every((x) => x.d > 0);
    return {
        exitLo, exitHi, exitTxt: exitLo === null ? '' : exitLo === exitHi ? signed(exitLo) : `${signed(exitLo)} to ${signed(exitHi)}`,
        exitBelow: !!(F.last && F.last.net !== null && exitLo !== null && F.last.net < exitLo),
        sameBlockPrev, peers, peerTxt: peers.map((x) => `${x.name} ${signed(x.prev)} → ${signed(x.now)}`).join(', '), allRose,
        similar: allRose && mv !== null && peers.every((x) => x.d >= mv - 5), mv,
        more: allRose && mv !== null && peers.every((x) => x.d >= mv * 1.5),
        exitList: exitPrev.map(signed).join(' and '),
        lead: (() => {
            const self = arr(v.bench).find((b) => b.self); const near = peers.slice().sort((a, b) => b.now - a.now)[0];
            return self && near && self.prev_net !== null ? { name: near.full, was: self.prev_net - near.prev, now: self.net - near.now } : null;
        })(),
        // Last month's average is pooled over its posts, so it leans to its busiest blocks.
        prevWeighted: (() => {
            const sd = prevB.map((x) => (x.pro || 0) + (x.anti || 0)); const tot = sd.reduce((a, b) => a + b, 0);
            return tot && sd.length >= 5 && (sd[0] + sd[1] + sd[2]) / tot >= 0.6 ? Math.round((100 * (sd[0] + sd[1] + sd[2])) / tot) : null;
        })(),
    };
};
/** Severity on one scale for both reports; a wave that has passed steps down a level. */
const SEV_NAMES = ['Low', 'Medium', 'High', 'Critical'];
const issueSev = (x) => {
    let i = x.critical >= 30 && x.net !== null && x.net <= -50 ? 3 : x.net !== null && x.net < 0 && x.critical >= 10 ? 2 : x.net === null || x.net < 20 ? 1 : 0;
    if (x.status === 'Peaked') {
        if (x.concentrated) return ['High · concentrated', 'h'];
        i = Math.max(0, i - 1); return [`${SEV_NAMES[i]} · peaked`, ['l', 'm', 'h', 'c'][i]];
    }
    return [SEV_NAMES[i], ['l', 'm', 'h', 'c'][i]];
};
/** The issue's month in words: shape, peak and the last block. */
const trendTxt = (x, bd) => {
    const wk = arr(x.weekly); const lastN = x.last_n ?? wk[wk.length - 1] ?? 0; const pk = x.peak;
    const peakEarly = pk && pk.n && pk.from && wk.lastIndexOf(pk.n) !== wk.length - 1;
    const tail = `${n(lastN)} in the last ${bd} days`;
    if (x.status === 'Peaked' && pk) return `Peaked ${rangeTxt(pk.from, pk.to)} (${n(pk.n)}); ${tail}`;
    if (x.status === 'Rising') return `Up in the second half${peakEarly ? `; peak ${rangeTxt(pk.from, pk.to)} (${n(pk.n)})` : ''}; ${tail}`;
    if (x.status === 'New') return `New this month; ${tail}`;
    return `${x.status || 'Steady'}; ${tail}`;
};
const andList = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** Farm mood on the two bases the issue chart uses: farming, and paddy procurement. */
const farmMood = (st) => {
    const m = arr(st?.issue_mood); const ag = m.find((x) => x.issue === 'Agriculture & Farmers'); const pd = m.find((x) => x.issue === 'Paddy procurement');
    return [ag && ag.net !== null ? `farming ${signed(ag.net)}` : '', pd && pd.net !== null ? `paddy procurement ${signed(pd.net)}` : ''].filter(Boolean).join(', ');
};
/**
 * One action plan for both reports, in one order: the three decisions, the
 * districts to brief, the scheme to fix, the home complaint, the hotspot note,
 * the threat check, then messaging.
 */
const planRows = (data, F, asOfIso, decisions) => {
    const st = data?.story || {}; const v = data?.visual || {}; const h = v.home; const SF = schemeFacts(data);
    const watch = arr(v.districts?.board).filter((x) => x.sided >= 10 && x.net !== null && x.net < 30).sort((a, b) => a.net - b.net).slice(0, 2);
    const praised = arr(data?.themes).filter((x) => x.net !== null && x.net >= 50 && x.pro + x.anti >= 10).sort((a, b) => (b.pro + b.anti) - (a.pro + a.anti));
    const comp = arr(h?.news?.latest).find((x) => x.side === 'anti');
    const hot = arr(st.hotspots)[0];
    return [
        ...decisions.map((d) => ({ action: d.action.replace(/\.$/, ''), area: d.title, owner: d.owner, by: d.by, pri: d.pri })),
        ...(watch.length ? [{ action: `Brief the ${andList(watch.map((x) => x.name))} district teams on what is raised there (mood ${watch.map((x) => signed(x.net)).join(', ')}; main issue ${andList([...new Set(watch.map((x) => x.issue?.name || 'politics'))])})`, area: 'Districts', owner: `Collectors, ${andList(watch.map((x) => x.name))}`, by: addDays(asOfIso, 7), pri: 'WITHIN 7 DAYS' }] : []),
        ...(SF.fix[0] ? [{ action: `Answer the ${shortScheme(SF.fix[0].name)} criticism with figures (public mood ${signed(SF.fix[0].net)})`, area: 'Schemes', owner: SF.fix[0].owner || 'Department concerned', by: addDays(asOfIso, 7), pri: 'WITHIN 7 DAYS' }] : []),
        ...(h && comp ? [{ action: `Respond to the home complaint in the news: “${clipT(comp.title, 62)}”`, area: 'Home ground', owner: `Collector, ${h.district}`, by: addDays(asOfIso, 4), pri: 'WITHIN 7 DAYS' }] : []),
        ...(hot ? [{ action: `One-page ground note on ${hot.name} (${n(hot.anti)} of ${n(hot.sided)} public posts naming the Deputy CM critical)`, area: 'District', owner: `Collector, ${hot.name}`, by: addDays(asOfIso, 7), pri: 'WITHIN 7 DAYS' }] : []),
        ...(data?.flagged?.critical ? [{ action: `Check by hand the ${n(data.flagged.critical)} posts the classifier flagged this month for threats; report confirmed ones`, area: 'Safety', owner: 'Social media cell, with police cyber cell', by: addDays(asOfIso, 1), pri: 'DECIDE TODAY' }] : []),
        ...(SF.amp.length || praised.length ? [{ action: [SF.amp.length ? `Amplify ${andList(SF.amp.map((x) => shortScheme(x.name)))}` : '', praised.length ? `${SF.amp.length ? 'keep' : 'Keep'} messaging on ${andList(praised.slice(0, 3).map((x) => x.label.split(' /')[0].toLowerCase()))}` : ''].filter(Boolean).join('; '), area: 'Messaging', owner: 'Deputy CM media team, DPR', by: 'Ongoing', pri: 'OPPORTUNITY' }] : []),
    ];
};

/** Goodwill bands, credit-score style. */
const GW_BANDS = [[0, 40, '#d9534f', 'Weak'], [40, 60, '#f0ad4e', 'Fair'], [60, 75, '#8bc34a', 'Good'], [75, 100, '#2e7d32', 'Strong']];
const gwBand = (v) => GW_BANDS.find(([a, b]) => v >= a && (v < b || b === 100)) || GW_BANDS[0];
/** Goodwill meter: a 0–100 dial in four bands, the needle on this month, a tick on last month. */
const gwGauge = (score, prev, { w = 210 } = {}) => {
    const cx = 105; const cy = 100; const r = 80; const sw = 20;
    const pt = (v, rr = r) => { const a = Math.PI * (1 - v / 100); return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)]; };
    const arc = (a, b) => { const [x1, y1] = pt(a); const [x2, y2] = pt(b); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
    const [nx, ny] = pt(score, r - 4); const band = gwBand(score);
    const pv = prev !== null && prev !== undefined ? [pt(prev, r - sw / 2 - 3), pt(prev, r + sw / 2 + 3)] : null;
    return `<svg viewBox="0 0 210 128" width="${w}" style="display:block;max-width:100%">
${GW_BANDS.map(([a, b, c]) => `<path d="${arc(a + (a ? 0.6 : 0), b - (b < 100 ? 0.6 : 0))}" stroke="${c}" stroke-width="${sw}" fill="none"/>`).join('')}
${GW_BANDS.slice(1).map(([a]) => { const [x, y] = pt(a, r + sw / 2 + 7); return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="7.5" text-anchor="middle" fill="#64748b">${a}</text>`; }).join('')}
<text x="${cx - r}" y="${cy + 13}" font-size="7.5" text-anchor="middle" fill="#64748b">0</text><text x="${cx + r}" y="${cy + 13}" font-size="7.5" text-anchor="middle" fill="#64748b">100</text>
${pv ? `<line x1="${pv[0][0].toFixed(1)}" y1="${pv[0][1].toFixed(1)}" x2="${pv[1][0].toFixed(1)}" y2="${pv[1][1].toFixed(1)}" stroke="#0f2747" stroke-width="2" stroke-dasharray="2.5 2"/>` : ''}
<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#0f2747" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="5" fill="#0f2747"/>
<text x="${cx}" y="${cy - 26}" font-size="30" font-weight="800" text-anchor="middle" fill="#0f2747">${score}</text>
<text x="${cx}" y="${cy + 22}" font-size="10" font-weight="800" text-anchor="middle" fill="${band[2]}">${band[3].toUpperCase()}</text></svg>`;
};
const gwLegend = () => `<div style="display:flex;flex-wrap:wrap;gap:8px;font-size:7.6px;color:#64748b;margin-top:2px">${GW_BANDS.map(([a, b, c, l]) => `<span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${c};margin-right:3px;vertical-align:-1px"></i>${l} ${a}–${b === 100 ? 100 : b - 1}</span>`).join('')}<span>dashed tick = last month</span></div>`;

/** Band label with a borderline note and last month's band. */
const gwBandNote = (GW) => {
    const b = gwBand(GW.cur.index); const pb = GW.prev && GW.prev.index !== null ? gwBand(GW.prev.index) : null;
    const gap = GW.cur.index - b[0]; const border = b[0] > 0 && gap <= 2;
    const was = pb && pb !== b ? `${pb[3].toUpperCase()} last month` : '';
    return `${b[3].toUpperCase()}${border ? `, borderline (just above ${b[0]}${was ? `; ${was}` : ''})` : was ? ` (${was})` : ''}`;
};
/** What moved the index since last month, part by part. */
const gwMoved = (GW) => {
    if (!GW.prev) return '';
    const parts = [['public mood', 'mood'], ['press', 'press'], ['share of voice', 'sov']]
        .filter(([, k]) => GW.cur.parts[k] !== null && GW.prev.parts[k] !== null)
        .map(([l, k]) => `${l} ${signed(GW.cur.parts[k] - GW.prev.parts[k])} (${GW.prev.parts[k]}→${GW.cur.parts[k]})`);
    return parts.join(', ');
};

/** Goodwill facts: the three periods, the latest, and the change on the period before. */
const gwFacts = (data) => {
    const ps = arr(data?.goodwill?.periods);
    const cur = ps[ps.length - 1] || null; const prev = ps[ps.length - 2] || null; const first = ps[0] || null;
    if (!cur || cur.index === null) return null;
    return { ps, cur, prev, first, delta: prev && prev.index !== null ? cur.index - prev.index : null };
};
/** Scheme call against the leader's overall public mood: well above → amplify, well below → fix. */
const schemeCall = (x, overall) => (x.net === null || overall === null || overall === undefined ? null
    : x.net >= overall + 15 ? 'AMPLIFY' : x.net <= overall - 15 ? 'FIX' : 'HOLD');
const schemeFacts = (data) => {
    const all = arr(data?.schemes); const overall = data?.totals?.public_net;
    const rated = all.filter((x) => x.net !== null).map((x) => ({ ...x, call: schemeCall(x, overall) }));
    const unrated = all.filter((x) => x.net === null && x.n >= 5);
    return { rated, unrated, amp: rated.filter((x) => x.call === 'AMPLIFY'), fix: rated.filter((x) => x.call === 'FIX').sort((a, b) => b.n - a.n), overall };
};
const shortScheme = (nm) => String(nm).replace(/^Deendayal Upadhyay /, '').replace(/^Shri /, '');
const PRINT_OFFER = 'Next step on offer: add the print editions (district e-paper pages) of the main Telugu dailies. Their RSS feeds already bring in the online stories; the district print pages reach the rural and older readers that social media misses.';
/** The five main papers, from their RSS feeds this month: articles, and headlines naming the leader. */
const papersTable = (data, cls = 't', { tight = false } = {}) => {
    const src = data?.news?.sources; const ps = arr(src?.papers);
    if (!ps.length) return '';
    const td = tight ? ' style="padding:2px 4px"' : '';
    return `<table class="${cls}"><thead><tr><th>Paper (RSS feed)</th><th class="r">Articles</th><th class="r">Naming the Deputy CM</th><th class="r">Fav : crit</th></tr></thead><tbody>
${ps.map((x) => `<tr><td${td}><b>${esc(x.name)}</b></td><td class="r"${td}>${n(x.articles)}</td><td class="r"${td}>${n(x.naming)}</td><td class="r" style="white-space:nowrap${tight ? ';padding:2px 4px' : ''}">${x.naming ? `${n(x.pro)} : ${n(x.anti)}` : '—'}</td></tr>`).join('')}</tbody></table>`;
};
const planNoteShort = (data, F, asOfIso) => {
    const w = data?.window || {};
    const cal = arr(F?.cal).map((x) => x.label);
    return `Dates count from ${fmtDate(asOfIso)}. DECIDE TODAY: decide now, act within 1–3 days; WITHIN 7 DAYS: by ${addDays(asOfIso, 7)}.${cal.length ? ` Set ahead of the ${andList(cal)} (in the news)${F?.paddy || F?.rising ? ', with paddy procurement under way' : ''}.` : ''} All counts are for ${fmtDate(w.from)} – ${fmtDate(w.to)}.`;
};
/** How to read the action plan: what the dates count from, what the priorities mean, what they are timed for. */
const planNote = (data, F, asOfIso) => {
    const cal = arr(F?.cal).map((x) => x.label);
    return [
        `Dates count from the report date, ${fmtDate(asOfIso)}.`,
        `DECIDE TODAY: the decision is needed now, the action within 1–3 days. WITHIN 7 DAYS: done by ${addDays(asOfIso, 7)}. OPPORTUNITY: ongoing messaging.`,
        cal.length ? `The dates are set ahead of the ${andList(cal)} (in the news)${F?.paddy || F?.rising ? ', with paddy procurement under way' : ''}.` : '',
    ].filter(Boolean);
};

/** The decisions asked of the Deputy CM: the sharpest grievance, the rising topic, the next workforce item. */
const deckDecisions = (data, F) => {
    const asOf = data?.data_as_of || data?.generated_at;
    const out = [];
    if (F.g0) {
        const extra = F.linked(F.g0.issue).map((x) => `${lc1(x.label)}${x.status && x.status !== 'Open' ? ` (${x.status.toLowerCase()})` : ''}`);
        const passed = F.g0.status === 'Peaked';
        out.push({ title: F.g0.issue, owner: F.g0.owner, by: addDays(asOf, passed ? 7 : 2), pri: passed ? 'WITHIN 7 DAYS' : 'DECIDE TODAY',
            action: F.g0.kind === 'demand'
                ? `One dated statement on the demand${extra.length ? `, covering ${extra.join(', and ')}` : ''}; meet those leading it.`
                : 'Answer the specific allegations on record, with facts.' });
    }
    if (F.rising) {
        const ex = F.linked(F.paddy?.issue || '').concat(F.rising && /agri/i.test(F.rising.topic) ? F.linked('Paddy procurement') : []);
        const uniq = [...new Map(ex.map((x) => [x.key, x])).values()];
        const paddyNow = /agri/i.test(F.rising.topic) && (F.paddy || arr(data?.themes).some((x) => /paddy/i.test(x.label)));
        const owners = [F.rising.owner, ...uniq.map((x) => x.owner)].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
        out.push({ title: paddyNow ? 'Paddy procurement' : F.rising.topic,
            owner: owners.length > 1 ? `${owners[0]} (lead); ${owners.slice(1).join('; ')}` : owners.join(''),
            by: addDays(asOf, 3), pri: 'DECIDE TODAY',
            action: `Daily procurement figures and a complaint loop${uniq.length ? `; check whether the ${andList(uniq.map((x) => lc1(x.label)))} (last reported ${andList(uniq.map((x) => dm(x.last)))}) still affect procurement` : ''}.` });
    }
    const used = new Set([F.g0?.issue, 'Paddy procurement']);
    const nextW = F.work.filter((x) => !used.has(x.issue) && x.critical >= 5).sort((a, b) => b.critical - a.critical)[0];
    if (nextW) {
        out.push({ title: nextW.label, owner: nextW.owner || 'Department concerned', by: addDays(asOf, 7), pri: 'WITHIN 7 DAYS',
            action: `A dated answer on the demand: ${n(nextW.n)} headlines, ${n(nextW.critical)} critical, latest ${dm(nextW.last)}.` });
    }
    return out.slice(0, 3);
};

export const buildExecutiveBriefHtml = (data, opts = {}) => {
    const F = deckFacts(data);
    const { t, v, st } = F;
    const s = data?.subject || {}; const w = data?.window || {};
    const who = s.name ? `the Deputy CM` : 'the government';
    const asOf = data?.data_as_of || data?.generated_at;
    const decisions = deckDecisions(data, F);
    const specs = [];
    const P = (o) => specs.push(o);
    const mv = t.public_net !== null && t.prev_public_net !== null && t.prev_public_net !== undefined ? t.public_net - t.prev_public_net : null;
    const sc = Object.fromEntries(arr(data?.scorecard).map((r) => [r.key, r]));
    const GW = gwFacts(data); const SF = schemeFacts(data);

    /* ── 1. cover ── */
    const statusChip = data?.status === 'Critical' ? chip('Critical', 'red') : data?.status === 'Rising concern' ? chip(F.slide ? 'Rising concern · late slide' : 'Rising concern', 'amber') : (F.dip && (t.public_net - (t.prev_public_net ?? t.public_net)) > 0 ? chip('Up overall · dipped mid-month', 'green') : chip('Stable · no crisis', 'green'));
    const findings = [
        [`${data?.status === 'Critical' ? 'A difficult month.' : leaningOf(t.public_net) === 'favourable' ? 'A good month overall.' : 'A mixed month.'}`,
            `Supporters outnumber critics ${ratioTxt(t.pro, t.anti) || '—'} (${n(t.pro)} : ${n(t.anti)}); mood ${signed(t.public_net)}${mv === null ? '' : `, ${mv >= 0 ? 'up' : 'down'} ${Math.abs(mv)} on last month`}.`],
        F.slide ? ['But the last days slipped.', `Mood fell to ${signed(F.last.net)} on ${rangeTxt(F.last.from, F.last.to)}, from ${signed(F.peakEarlier)} earlier; ${n(F.last.anti)} of the ${n(t.anti)} critical public posts came in those ${v.trend.bucket_days} days${F.lastIssue ? `, led by ${lc1(F.lastIssue.issue)} (${n(F.lastIssue.weekly[F.lastIssue.weekly.length - 1])})` : ''}.`] : null,
        F.dip ? ['A mid-month dip, then recovery.', `Mood fell to ${signed(F.dip.net)} on ${rangeTxt(F.dip.from, F.dip.to)} and recovered to ${signed(F.last.net)} by ${rangeTxt(F.last.from, F.last.to)}. ${n(F.dip.anti)} of the ${n(t.anti)} critical public posts came in the dip${F.dipIssue && F.dipIssue.at ? `, led by ${lc1(F.dipIssue.issue)} (${n(F.dipIssue.at)})` : ''}.`] : null,
        F.g0 ? [`${F.g0.issue} draws the sharpest criticism.`, `${n(F.g0.critical)} of ${n(t.anti)} critical public posts${F.g0.concentrated ? `, ${n(F.g0.top3_posts)} of them from 3 accounts` : ''}.${F.work.length ? ` Offline, the news carries ${F.work.slice(0, 3).map((x) => `${lc1(x.label)} (${n(x.n)} headlines)`).join(', ')}.` : ''}`] : null,
        F.rising ? [`${F.rising.topic} is rising.`, `${pctTxt(F.rising.share_prev)} → ${pctTxt(F.rising.share_now)} of posts naming the Deputy CM (all accounts); ordinary people are favourable on ${farmMood(st)}${arr(F.rising.attack_lines)[0] ? `, but ${esc(F.rising.attack_lines[0].account)} is already questioning it` : ''}.`] : null,
    ].filter(Boolean).slice(0, 4);
    const sharp = F.g0;
    const tiles = [
        F.slide ? { l: `Public mood, last ${v.trend.bucket_days} days (${rangeTxt(F.last.from, F.last.to)})`, big: signed(F.last.net), c: D.red, s: `▼ from ${signed(F.peakEarlier)} earlier in the month`, sc: D.red }
            : F.dip ? { l: `Public mood, last ${v.trend.bucket_days} days (${rangeTxt(F.last.from, F.last.to)})`, big: signed(F.last.net), c: D.green, s: `▲ recovered from ${signed(F.dip.net)} (${rangeTxt(F.dip.from, F.dip.to)})`, sc: D.green }
            : { l: 'Critical share of public posts that took a side', big: pctTxt(sc.negative?.cur), s: sc.negative?.prev !== null && sc.negative?.prev !== undefined ? `${sc.negative.delta <= 0 ? '▼' : '▲'} from ${pctTxt(sc.negative.prev)} last month` : '', sc: sc.negative?.delta <= 0 ? D.green : D.red },
        GW ? { l: 'Goodwill Index (0–100)', big: `${n(GW.cur.index)} <span style="font-size:15px;color:${D.slate}">/ 100</span>`, s: GW.delta === null ? '' : `${GW.delta >= 0 ? '▲' : '▼'} from ${n(GW.prev.index)} last month${GW.first && GW.first !== GW.prev && GW.first.index !== null ? `, ${n(GW.first.index)} the month before` : ''}`, sc: GW.delta !== null && GW.delta < 0 ? D.red : D.green }
            : data?.news ? { l: 'News headlines, favourable vs critical', big: `${n(data.news.pro)} <span style="font-size:15px;color:${D.slate}">vs</span> ${n(data.news.anti)}`, s: data.news.pro >= 5 * Math.max(1, data.news.anti) ? 'Media is friendly' : 'Mixed coverage', sc: D.green } : null,
        sc.sov ? { l: `Deputy CM's share of voice vs ${arr(data?.peers).join(', ')}`, big: pctTxt(sc.sov.cur), s: sc.sov.prev !== null ? `${sc.sov.delta >= 0 ? '▲' : '▼'} from ${pctTxt(sc.sov.prev)}` : '', sc: sc.sov.delta >= 0 ? D.green : D.red } : null,
        sharp ? { l: `Sharpest issue: ${lc1(sharp.issue)}`, big: `${n(sharp.critical)} : ${n(sharp.supportive)}`, c: D.red, s: 'critical : supportive public posts', sc: D.slate } : null,
    ].filter(Boolean);
    const cover = `<div style="background:${D.navy};color:#fff;padding:12px 18px 12px;border-bottom:4px solid ${D.gold};border-radius:3px;display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:9px">
<div><div class="kick" style="color:#e0b456;border-color:#e0b456">Prepared for the ${esc(preparedFor(data))} · Confidential</div>
<div style="font-size:25px;font-weight:800;margin:5px 0 3px">Monthly Public Perception Brief</div>
<div style="font-size:11.5px;color:#cbd5e1">${esc(s.name ? `Shri ${s.name}, ${s.role || ''}` : data?.state || '')} · ${esc(fmtDate(w.from))} – ${esc(fmtDate(w.to))} · Social media and news analysis</div></div>
<div style="display:flex;align-items:center;gap:14px"><div style="background:#fff;border-radius:4px;padding:5px 9px;text-align:center"><img src="${BCSS_MARK}" alt="" style="height:30px;display:block;margin:0 auto"/><div style="font-size:7px;font-weight:800;color:${D.navy};white-space:nowrap">JSP Political Watch</div><div style="font-size:6.5px;color:${D.gold};font-weight:700">Think Big | AI-First</div></div><div style="text-align:right;font-size:9px;color:#cbd5e1;line-height:1.6;white-space:nowrap">Prepared for the Deputy CM's office · ${esc(fmtDate(asOf))}<br/>Data as of ${esc(fmtIst(asOf))}<br/>Report ID ${esc(reportIdOf(data, 'EB'))}</div></div></div>
<div class="g" style="grid-template-columns:0.95fr 1.25fr 1.15fr">
<div class="card" style="text-align:center"><h3>Public mood towards ${who}</h3><div class="cs">Public posts that took a side, −100 to +100</div>${gauge(t.public_net, t.prev_public_net)}
<div style="margin:5px 0 7px">${statusChip}</div>
<div style="display:flex;justify-content:space-around"><div><div class="big" style="color:${D.green}">${n(t.pro)}</div><div class="lbl">support</div></div><div><div class="big" style="color:${D.red}">${n(t.anti)}</div><div class="lbl">criticise</div></div></div></div>
<div class="card"><h3>Key findings</h3><div class="cs">&nbsp;</div><ol class="kf">${findings.map(([b, x], i) => `<li><em>${i + 1}</em><span><b>${esc(b)}</b> ${x}</span></li>`).join('')}</ol></div>
<div class="card"><h3>Decisions sought</h3><div class="cs">Full action plan on the last page</div>${decisions.map((d, i) => `<div class="dec"><b>${i + 1} · ${esc(d.title)}:</b> ${esc(d.action)}<span class="o">${esc(d.owner)} · by ${esc(d.by)}</span></div>`).join('')}</div></div>
<div class="g" style="grid-template-columns:repeat(${tiles.length},1fr);margin-top:8px">${tiles.map((x) => `<div class="card"><div class="lbl">${esc(x.l)}</div><div class="big" style="${x.c ? `color:${x.c}` : ''}">${x.big}</div><div style="font-size:9px;font-weight:700;color:${x.sc}">${esc(x.s)}</div></div>`).join('')}</div>
<div style="margin-top:5px;background:#eef3fb;border-left:4px solid #2563eb;border-radius:3px;padding:4px 11px;font-size:8px;line-height:1.4"><b style="color:#2563eb">About JSP Political Watch.</b> A political intelligence platform: it reads social media and news, tags every post by stance and issue, and separates official publicity from ordinary people. <br/><b style="color:#2563eb">About this data.</b> ${esc(dataNote(data, F))} No government, survey or polling data.</div>`;
    P({ body: cover });

    /* ── 2. method ── */
    const c = data?.collection || {};
    const funnel = [
        { v: c.cur, label: 'Political posts collected in these 30 days', s: `all of ${data?.state || 'the state'}, ${fmtDate(w.from)} – ${fmtDate(w.to)}`, color: '#6b7a99' },
        { v: t.mentions, label: `Posts naming ${s.name ? 'the Deputy CM' : 'leaders'}`, s: data?.news ? `plus ${n(data.news.n)} news headlines from RSS feeds, read separately` : '', color: '#2f4b7c' },
        { v: t.public, label: 'Written by ordinary people', s: 'party, government, opposition and media removed', color: D.teal },
        { v: t.public_sided, label: 'Took a clear side', s: `for or against ${who}`, color: '#26877f' },
    ];
    const fmax = Math.max(1, c.cur || t.mentions);
    const method = `<div class="g" style="grid-template-columns:1.05fr 1fr">
<div class="card"><h3>The filter</h3><div class="cs">Each step removes noise; only the last two layers measure public opinion</div>
${funnel.map((f) => `<div style="display:grid;grid-template-columns:44% 1fr;gap:10px;align-items:center;margin:4px 0"><div><div style="width:${Math.max(14, (100 * f.v) / fmax)}%;min-width:66px;white-space:nowrap;background:${f.color};color:#fff;font-weight:800;font-size:11px;text-align:right;padding:5px 8px;border-radius:3px">${n(f.v)}</div></div><div><b style="font-size:9.5px">${esc(f.label)}</b><div class="small">${esc(f.s)}</div></div></div>`).join('')}
<div style="display:grid;grid-template-columns:44% 1fr;gap:10px;align-items:center;margin:4px 0"><div style="display:flex;gap:2px;width:${Math.max(14, (100 * t.public_sided) / fmax)}%;min-width:104px"><div style="flex:${t.pro};min-width:46px;background:${D.green};color:#fff;font-weight:800;font-size:10px;text-align:center;padding:5px 2px;border-radius:3px 0 0 3px">${n(t.pro)}</div><div style="flex:${Math.max(t.anti, t.pro / 4)};min-width:46px;background:${D.red};color:#fff;font-weight:800;font-size:10px;text-align:center;padding:5px 2px;border-radius:0 3px 3px 0">${n(t.anti)}</div></div><div><b style="font-size:9.5px">Support vs criticise</b><div class="small">this is the public mood score: ${signed(t.public_net)}</div></div></div>
<h3 style="margin-top:9px">Coverage: ${esc(fmtDate(w.from))} – ${esc(fmtDate(w.to))} only</h3><div class="small" style="font-size:9px;line-height:1.5">India time. Social: ${esc(arr(data?.platforms).map((p) => p.name).join(', '))} posts and comments. News: ${n(data?.news?.sources?.articles || 0)} articles from the RSS feeds of ${n(data?.news?.sources?.outlets || 0)} outlets, the five main papers included (table, right).</div>
<div style="margin-top:6px;background:#eef3fb;border-left:3px solid #2563eb;padding:4px 8px;font-size:8.8px;line-height:1.45">${esc(PRINT_OFFER)}</div></div>
<div class="g" style="grid-template-rows:auto auto">
<div class="card"><h3>How an issue gets flagged</h3><div class="cs">Applied to every topic, every month</div><div class="g" style="grid-template-columns:repeat(4,1fr);gap:10px">
${[['Classify', 'Each post is tagged by topic and stance; themes are matched on the text.'], ['Weigh', 'Count support vs criticism among ordinary people only.'], ['Trace', 'Who is posting: a few accounts (concentrated) or many (broad)?'], ['Verify', 'Cross-check with news headlines and hand review of flagged posts.']]
        .map(([h, x], i) => `<div><div style="width:20px;height:20px;border-radius:50%;background:${D.navy};color:#fff;font-weight:700;text-align:center;line-height:20px;font-size:10px">${i + 1}</div><b style="display:block;margin-top:4px;font-size:10.5px;color:${D.navy}">${h}</b><div class="small" style="font-size:8.8px;line-height:1.45">${x}</div></div>`).join('')}</div></div>
<div class="g" style="grid-template-columns:0.8fr 1.2fr"><div class="card"><h3>Where the posts come from</h3><div class="cs">Posts naming ${who}, this month</div>${hbars(arr(data?.platforms).map((p) => ({ label: esc(p.name), v: p.share, txt: `${pctTxt(p.share)}`, color: '#2f4b7c' })), { lw: 62, max: 100 })}
<div class="small" style="margin-top:5px">Language: ${arr(data?.languages).slice(0, 3).map((l) => `${esc(l.name.replace('Roman script (English / Hinglish)', 'Roman script').replace('Hindi–English mixed', 'Hinglish'))} ${pctTxt(l.share)}`).join(', ')}.</div></div>
<div class="card"><h3>Newspapers, from their RSS feeds</h3><div class="cs">This month · all ${n(data?.news?.sources?.articles || 0)} articles from ${n(data?.news?.sources?.outlets || 0)} outlets come in by RSS</div>${papersTable(data)}</div></div></div></div>`;
    P({ kick: '01 · Methodology', title: `From ${n(c.cur)} posts to the ${n(t.public_sided)} public posts that measure mood`,
        sub: 'Official publicity is separated from what ordinary people say; every issue is then tested for who is behind it.', body: method,
        imp: `${n(t.public_sided)} posts measure public mood: enough to show direction. Treat ground reports as the tie-breaker.` });

    /* ── 3. who drives ── */
    const mix = Object.fromEntries(arr(v.voice_mix?.cur).map((x) => [x.voice, x.n]));
    const off = arr(data?.accounts?.official); const top5 = off.slice(0, 5).reduce((a, x) => a + x.posts, 0);
    const ownN = mix['Party / official'] || 0; const pubN = mix.Public || 0;
    const drive = `<div class="card" style="margin-bottom:8px"><h3>Who wrote the ${n(t.mentions)} posts</h3><div class="legend" style="margin:2px 0 6px"><span><i style="background:#2f4b7c"></i>Top 5 party &amp; government accounts</span><span><i style="background:#a3b1c9"></i>Other party &amp; government accounts</span><span><i style="background:#7c8db0"></i>Media</span><span><i style="background:${D.teal}"></i>Ordinary people</span><span><i style="background:#7b4fa0"></i>Opposition</span></div>
${stackBar([{ label: 'Top 5 party & government accounts', v: top5, color: '#2f4b7c' }, { label: 'Other party & govt', v: Math.max(0, ownN - top5), color: '#a3b1c9' }, { label: 'Media', v: mix.Media || 0, color: '#7c8db0' }, { label: 'Ordinary people', v: pubN, color: D.teal }, { label: 'Opposition', v: mix.Opposition || 0, color: '#7b4fa0' }], 36)}</div>
<div class="g" style="grid-template-columns:1fr 1.15fr 1fr">
<div class="card"><h3>Party &amp; government accounts</h3><div class="cs">Posts naming ${who} this month</div>${hbars(off.slice(0, 5).map((a) => ({ label: esc(a.name), v: a.posts, color: '#2f4b7c' })), { lw: 105 })}</div>
<div class="card"><h3>Public voices that travelled furthest</h3><div class="cs">Engagement (likes, shares, comments) · colour = stance</div>${hbars(arr(data?.accounts?.public).slice(0, 6).map((a) => ({ label: `${esc(a.name)} <span class="small">(${n(a.posts)})</span>`, v: a.engagement, color: a.stance === 'Supportive' ? D.green : a.stance === 'Critical' ? D.red : D.grey })), { lw: 125 })}
<div class="legend"><span><i style="background:${D.green}"></i>supportive</span><span><i style="background:${D.grey}"></i>neutral</span><span><i style="background:${D.red}"></i>critical</span><span>(posts in brackets)</span></div></div>
<div class="card"><h3>Opposition</h3><div class="cs">Attack posts naming ${who}</div>${hbars(arr(v.attackers).slice(0, 5).map((a) => ({ label: esc(a.name), v: a.posts, txt: `${n(a.posts)} · ${n(a.engagement)} eng.`, color: '#7b4fa0' })), { lw: 105 })}</div></div>
<div class="g" style="grid-template-columns:1fr 1fr;margin-top:8px">${data?.accounts?.concentration ? `<div class="card"><b>${data.accounts.concentration.top5_share < 20 ? 'Broad-based, not driven by a few accounts.' : 'Concentrated in a few accounts.'}</b> <span class="small" style="font-size:9.5px">The 5 most active public accounts wrote ${pctTxt(data.accounts.concentration.top5_share)} of public posts (${n(data.accounts.concentration.top5_posts)}).</span></div>` : ''}
${data?.accounts?.new_voices?.accounts ? `<div class="card"><b>${n(data.accounts.new_voices.accounts)} new accounts joined</b> <span class="small" style="font-size:9.5px">and wrote ${pctTxt(data.accounts.new_voices.share)} of public posts${data.accounts.new_voices.net !== null ? `, ${leaningOf(data.accounts.new_voices.net)} on balance (mood ${signed(data.accounts.new_voices.net)})` : ''}.</span></div>` : ''}</div>`;
    P({ kick: '02 · Who is driving the conversation', title: ownN > pubN ? `Party and government posts outnumber ordinary people's ${ratioTxt(ownN, pubN)}` : 'Ordinary people lead the conversation',
        sub: `Who wrote the ${n(t.mentions)} posts that named ${who}, and which voices travelled furthest.`, body: drive,
        imp: `Volume is largely official (${pctTxt(pct1(ownN, t.mentions))} of posts). Read the public slice (${pctTxt(pct1(pubN, t.mentions))}) for real mood, not total mentions.` });

    /* ── 4. who criticises ── */
    const mood = arr(st.issue_mood);
    const workIssues = new Set(F.work.map((x) => x.issue).filter(Boolean).concat(['Pensions & Welfare']));
    const critTop = mood.filter((x) => x.anti >= 3).sort((a, b) => b.anti - a.anti).slice(0, 8);
    const critOther = t.anti - critTop.reduce((a, x) => a + x.anti, 0);
    const critRows = critOther > 0 ? [...critTop, { issue: 'All other issues', anti: critOther }] : critTop;
    const indiv = arr(v.critics).find((x) => x.voice === 'Public' && !arr(F.g0?.top_accounts).some((a) => a.name === x.name));
    const behind = [
        F.g0 && F.g0.concentrated ? `<div style="margin-bottom:8px">${chip('Concentrated', 'red')} <b style="font-size:10.5px">${esc(F.g0.issue)}</b>
<div style="display:flex;height:9px;margin:5px 0 3px;border-radius:2px;overflow:hidden"><div style="width:${pct1(F.g0.top3_posts, F.g0.critical)}%;background:${D.red}"></div><div style="flex:1;background:${D.lred}"></div></div>
<div class="hi">3 accounts wrote ${n(F.g0.top3_posts)} of ${n(F.g0.critical)} critical posts: ${arr(F.g0.top_accounts).map((a) => `<b>${esc(a.name)}</b> (${n(a.n)})`).join(', ')}.</div></div>` : '',
        indiv ? `<div style="margin-bottom:8px">${chip('Individual', 'grey')} <b style="font-size:10.5px">${esc(indiv.name)}</b><div class="hi">${n(indiv.posts)} critical posts, ${n(indiv.engagement)} engagements${indiv.issue ? `, ${n(indiv.issue_n)} on ${esc(lc1(indiv.issue))}` : ''}.</div></div>` : '',
        st.opposition ? `<div style="margin-bottom:8px">${chip('Opposition', 'violet')} <b style="font-size:10.5px">${n(st.opposition.posts)} attack posts</b><div class="hi">From ${n(st.opposition.accounts)} accounts, ${n(st.opposition.engagement)} engagements; mostly ${arr(st.opposition.topics).slice(0, 2).map((x) => esc(x.name)).join(' and ')}.</div></div>` : '',
        data?.news ? `<div>${chip('Media', 'blue')} <b style="font-size:10.5px">${n(data.news.anti)} critical headlines</b>${hbars(arr(data.news.critical_outlets).map((o) => ({ label: esc(o.name), v: o.anti, color: '#7c8db0' })), { lw: 110 })}</div>` : '',
    ].join('');
    const offline = F.work.length ? `<div class="card warm"><h3>Offline, from the news</h3><div class="cs">Headlines this month across all monitored outlets</div>
${F.work.map((x) => `<div style="border-bottom:1px solid #ecd9b5;padding:4px 0 5px"><div style="display:flex;justify-content:space-between;gap:6px"><b style="font-size:10px;color:${D.navy}">${esc(x.label)}</b>${chip(`${n(x.n)} headlines · ${n(x.critical)} critical`, x.critical >= 10 ? 'red' : 'amber')}</div>
<div class="small" style="font-size:8.5px;line-height:1.45">${esc(rangeTxt(x.first, x.last))} · latest: “${esc(clipT(x.latest[0]?.title, 95))}” (${esc(x.latest[0]?.source || '')})</div></div>`).join('')}</div>` : '';
    const workCrit = critRows.filter((x) => workIssues.has(x.issue)).reduce((a, x) => a + x.anti, 0);
    P({ kick: '03 · Who is criticising, and who is behind it', title: F.g0 ? `${pctTxt(pct1(F.g0.critical, t.anti))} of the criticism is one issue: ${lc1(F.g0.issue)}` : 'Where the criticism comes from',
        sub: `Where the ${n(t.anti)} critical public posts point, who leads them, and what is happening offline.`,
        body: `<div class="g" style="grid-template-columns:1fr 1fr 1.1fr"><div class="card"><h3>What the critics are about</h3><div class="cs">Critical public posts by issue (each post counted once)</div>
${hbars(critRows.map((x) => ({ label: esc(x.issue), v: x.anti, color: workIssues.has(x.issue) ? D.red : D.salmon })), { lw: 120 })}
<div class="legend"><span><i style="background:${D.red}"></i>pay, paddy procurement, pensions</span><span><i style="background:${D.salmon}"></i>other</span></div></div>
<div class="card"><h3>Who is behind it</h3><div class="cs">The voices and outlets leading criticism</div>${behind}</div>${offline}</div>`,
        imp: workCrit ? `Pay, paddy procurement and pensions together are ${pctTxt(pct1(workCrit, t.anti))} of critical public posts (${n(workCrit)} of ${n(t.anti)})${F.work.length ? `, and ${n(F.work.length)} labour and recruitment disputes are in the news` : ''}. One coordinated response beats separate ones.` : 'Criticism is spread across issues; answer each on facts.' });

    /* ── 5. comparison ── */
    const bench = arr(v.bench);
    const peerRows = bench.map((b) => {
        const val = b.net ?? 0; const x0 = 50; const w2 = Math.abs(val) / 2;
        return `<div style="display:grid;grid-template-columns:105px 1fr 70px;align-items:center;gap:6px;margin:5px 0;font-size:9.5px"><span${b.self ? ' style="font-weight:800"' : ''}>${esc(b.name)}</span>
<span style="position:relative;height:13px;background:${D.light};border-radius:2px"><i style="position:absolute;left:${val >= 0 ? x0 : x0 - w2}%;width:${w2}%;top:0;bottom:0;background:${val >= 0 ? D.green : D.red};border-radius:2px"></i><i style="position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#94a3b8"></i>
${b.prev_net !== null ? `<i style="position:absolute;left:${50 + b.prev_net / 2}%;top:-3px;bottom:-3px;width:0;border-left:2px dashed ${D.navy}"></i>` : ''}</span>
<span><b>${signed(b.net)}</b> <span class="small">${b.prev_net !== null ? `was ${signed(b.prev_net)}` : ''}</span></span></div>`;
    }).join('');
    const neutralNews = data?.news ? data.news.n - data.news.pro - data.news.anti : 0;
    const C = cmpFacts(data, F); const nv = data?.accounts?.new_voices?.accounts;
    const comp = `<div class="g" style="grid-template-columns:1.05fr 1fr">
<div class="card"><h3>This month vs last month</h3><div class="cs">Green = favourable movement, red = unfavourable</div>
<div class="g" style="grid-template-columns:1fr 1fr 1fr">${slope('Public mood (net)', sc.net?.prev, sc.net?.cur, 'up', signed)}${slope('Critical share of public posts that took a side', sc.negative?.prev, sc.negative?.cur, 'down', pctTxt)}${slope('Share of voice vs peers', sc.sov?.prev, sc.sov?.cur, 'up', pctTxt)}</div>
<h3 style="margin-top:4px">Public mood in ${v.trend?.bucket_days}-day blocks</h3><div class="cs">Net among public posts that took a side, in ${v.trend?.bucket_days}-day blocks: this month (solid) against last month (dashed)</div>${weekLines(v.trend)}</div>
<div class="g" style="grid-template-rows:auto auto auto">
<div class="card"><h3>${esc(s.name || 'Leader')} against opposition leaders</h3><div class="cs">Public mood towards each, this month · dashed tick = last month</div>${peerRows}</div>
<div class="card"><h3>Share of voice</h3><div class="cs">Posts naming each, this month</div>${stackBar(bench.map((b, i) => ({ label: b.name, v: b.mentions, color: i === 0 ? '#2f4b7c' : ['#7b4fa0', '#9b7ab8', '#bba3cf'][i - 1] || '#ccc' })), 30)}</div>
${data?.news ? `<div class="card"><h3>News tone</h3><div class="cs">${n(data.news.n)} headlines naming ${who}</div>${stackBar([{ label: 'Favourable', v: data.news.pro, color: D.green }, { label: 'Neutral', v: neutralNews, color: D.grey }, { label: 'Critical', v: data.news.anti, color: D.red }], 30)}
<div class="small" style="margin-top:4px">Most coverage: ${arr(data.news.outlets).map((o) => `${esc(o.name)} (${n(o.n)})`).join(', ')}.</div></div>` : ''}</div></div>
<div class="small" style="margin-top:5px">Volumes and the public's share of posts are not compared with last month: platform coverage differed between the months, so only ratios are compared.${C.prevWeighted ? ` Last month's average (${signed(t.prev_public_net)}) is pooled over its posts, and its first three blocks carried ${C.prevWeighted}% of them.` : ''}</div>`;
    P({ kick: '04 · Comparison', title: F.slide ? `Better than last month overall, but the last ${v.trend.bucket_days} days slipped to ${signed(F.last.net)}` : F.dip && C.exitBelow ? 'Up on the month, but it ended below last month’s close' : F.dip ? `Better than last month; a mid-month dip to ${signed(F.dip.net)} has recovered to ${signed(F.last.net)}` : `${mv !== null && mv >= 0 ? 'Better' : 'Weaker'} than last month, and ahead of the opposition`,
        sub: `This month against last month, and against ${esc(arr(data?.peers).join(', '))}.`, body: comp,
        imp: F.slide ? `The month's average hides a late slide: mood fell from ${signed(F.peakEarlier)} to ${signed(F.last.net)} in ${rangeTxt(F.last.from, F.last.to)}${F.lastIssue ? `, as ${lc1(F.lastIssue.issue)} posts surged (${n(F.lastIssue.weekly[F.lastIssue.weekly.length - 1])} in those days)` : ''}. Watch the next two weeks before calling the month a gain.`
            : F.dip && C.exitBelow ? `Mood is up on last month's average (${signed(t.prev_public_net)} → ${signed(t.public_net)}), but last month ended higher (${C.exitList} in its last two blocks) than this month did (${signed(F.last.net)}).${C.sameBlockPrev !== null && C.sameBlockPrev - F.dip.net >= 10 ? ` The ${rangeTxt(F.dip.from, F.dip.to)} block was ${n(C.sameBlockPrev - F.dip.net)} points below the same block last month.` : ''}${C.allRose ? ` Opposition leaders rose ${C.more ? 'more than the Deputy CM did' : 'too'} (${C.peerTxt})${C.lead ? `; the Deputy CM's lead over ${C.lead.name} narrowed from ${n(C.lead.was)} to ${n(C.lead.now)} points` : ''}${nv ? `, and ${n(nv)} new accounts joined` : ''}, so part of the lift is a wider baseline shift.` : ''} Read it as direction, not as a precise gain.`
            : F.dip ? `Mood dipped to ${signed(F.dip.net)} on ${rangeTxt(F.dip.from, F.dip.to)}${F.dipIssue && F.dipIssue.at ? `, when ${lc1(F.dipIssue.issue)} posts peaked (${n(F.dipIssue.at)} in those days)` : ''}, and recovered to ${signed(F.last.net)}. The issue behind the dip is not settled: answer it before it returns.`
            : 'Every quality measure is compared like with like; volumes are not.' });

    /* ── 5b. goodwill index and scheme goodwill ── */
    if (GW) {
        const cols = GW.ps;
        const partRow = (label, key, base) => `<tr><td><b>${label}</b></td>${cols.map((p, i) => `<td class="r"${i === cols.length - 1 ? ' style="font-weight:800"' : ''}>${p.parts[key] === null ? '—' : n(p.parts[key])}</td>`).join('')}<td class="small">${base}</td></tr>`;
        const cb = GW.cur.base;
        const gwCard = `<div class="card"><h3>Goodwill Index</h3><div class="cs">One 0–100 score for the Deputy CM's standing: three measures, equal weight</div>
<div style="display:grid;grid-template-columns:190px 1fr;gap:10px;align-items:center"><div style="text-align:center">${gwGauge(GW.cur.index, GW.prev?.index, { w: 190 })}
${GW.delta !== null ? `<div style="font-size:10px;font-weight:800;color:${GW.delta >= 0 ? D.green : D.red}">${GW.delta >= 0 ? '▲' : '▼'} ${Math.abs(GW.delta)} on last month</div>` : ''}<div style="font-size:8.6px;font-weight:700;color:${D.navy}">${esc(gwBandNote(GW))}</div></div>
<div><div style="font-size:9px;font-weight:700;color:${D.slate};margin-bottom:2px">3-month trend</div>${gwLine(cols, { color: D.navy })}</div></div>${gwLegend()}
<table class="t" style="margin-top:6px"><thead><tr><th>Measure (0–100)</th>${cols.map((p) => `<th class="r">${esc(rangeTxt(p.from, p.to))}</th>`).join('')}<th>This month's base</th></tr></thead><tbody>
${partRow('Public mood', 'mood', `net ${signed(cb.net)} from ${n(cb.sided)} public posts that took a side`)}
${partRow('Favourable press', 'press', `${n(cb.favourable)} of ${n(cb.headlines)} headlines naming the Deputy CM`)}
${partRow('Share of voice', 'sov', `${n(cb.sov_n)} of ${n(cb.sov_total)} posts naming him or ${esc(arr(data.goodwill.peers).join(', '))}`)}
<tr style="background:${D.light}"><td><b>Goodwill Index</b></td>${cols.map((p) => `<td class="r"><b>${p.index === null ? '—' : n(p.index)}</b></td>`).join('')}<td class="small">average of the three measures</td></tr></tbody></table>
<div class="small" style="margin-top:4px">Public mood rescaled from −100…+100 to 0…100. Each measure is a ratio, so months compare fairly whatever the volume.</div></div>`;
        const callChip = (c2) => chip(c2, c2 === 'AMPLIFY' ? 'green' : c2 === 'FIX' ? 'red' : 'grey');
        const fx = SF.fix[0];
        const schRows = SF.rated.map((x) => {
            const wv = (Math.abs(x.net) / 100) * 46;
            return `<tr><td><b>${esc(shortScheme(x.name))}</b><div class="small">${n(x.n)} posts · ${n(x.news.n)} headlines</div></td>
<td style="width:34%"><span style="position:relative;display:block;height:13px"><i style="position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#94a3b8"></i><i style="position:absolute;${x.net >= 0 ? 'left:50%' : `left:${50 - wv}%`};width:${wv}%;top:1px;bottom:1px;background:${x.call === 'FIX' ? D.amber : x.net >= 0 ? D.green : D.red};border-radius:2px"></i></span></td>
<td class="r"><b>${signed(x.net)}</b> <span class="small">(${n(x.pro)} : ${n(x.anti)})</span></td><td class="r small">${x.news.n ? `${n(x.news.pro)} : ${n(x.news.anti)}` : '—'}</td><td>${callChip(x.call)}</td></tr>`;
        }).join('');
        const schCard = SF.rated.length ? `<div class="card"><h3>Scheme goodwill: what to amplify, what to fix</h3><div class="cs">Flagship schemes by public mood (ordinary people who took a side), against the Deputy CM's overall ${signed(SF.overall)} · all posts on the scheme, not only those naming the Deputy CM</div>
<table class="t"><thead><tr><th>Scheme</th><th>Public mood</th><th class="r">For : against</th><th class="r">News fav : crit</th><th>Call</th></tr></thead><tbody>${schRows}</tbody></table>
${SF.unrated.length ? `<div class="small" style="margin-top:4px">Too few public posts to rate: ${SF.unrated.map((x) => `${esc(shortScheme(x.name))} (${n(x.sided)} public posts took a side)`).join(', ')}. A scheme is rated when 10 or more did.</div>` : ''}
${fx ? `<div class="hi" style="margin-top:6px;border-left:3px solid ${D.amber};padding-left:7px"><b>${esc(shortScheme(fx.name))}</b> ${fx.news.n >= Math.max(...arr(data?.schemes).map((x) => x.news.n)) ? 'is the most-discussed scheme in the news' : 'is in the news'} (${n(fx.news.n)} headlines, ${n(fx.news.pro)} favourable) but the public is cooler (${signed(fx.net)}: ${n(fx.anti)} of ${n(fx.sided)} public posts that took a side are critical).${fx.news.critical_latest ? ` Latest critical headline: “${esc(clipT(fx.news.critical_latest.title, 110))}” (${esc(fx.news.critical_latest.source || '')}, ${esc(dm(fx.news.critical_latest.date))}).` : ''}</div>` : ''}
<div class="legend"><span>AMPLIFY: 15+ points above the Deputy CM's overall mood</span><span>FIX: 15+ points below</span><span>HOLD: in between</span></div></div>` : '';
        P({ kick: '05 · Goodwill', title: `Goodwill Index ${n(GW.cur.index)} / 100${GW.delta !== null ? `, ${GW.delta >= 0 ? 'up' : 'down'} from ${n(GW.prev.index)} last month` : ''}${GW.first && GW.first !== GW.prev && GW.first.index !== null ? ` and ${n(GW.first.index)} the month before` : ''}`,
            sub: 'One score for the Deputy CM\'s standing over three months, and the flagship schemes ranked by public goodwill: what to amplify, not only what to fix.',
            body: `<div class="g" style="grid-template-columns:1fr 1.15fr">${gwCard}${schCard}</div>`,
            imp: `${SF.amp.length ? `Amplify ${SF.amp.map((x) => `${esc(shortScheme(x.name))} (${signed(x.net)})`).join(' and ')}: the public already rates ${SF.amp.length > 1 ? 'them' : 'it'} well above the Deputy CM's overall mood. ` : ''}${fx ? `${esc(shortScheme(fx.name))}${fx.owner ? ` (${esc(fx.owner)})` : ''}: answer the specific claims in the critical coverage with figures.` : ''}` });
    }

    /* ── 6. issues ── */
    const maxAbs = 100;
    const divRows = mood.slice().sort((a, b) => b.net - a.net).map((x, i) => {
        const wv = (Math.abs(x.net) / maxAbs) * 46;
        return `<div style="display:grid;grid-template-columns:150px 50px 1fr;align-items:center;gap:6px;padding:3px 6px;font-size:9.3px;background:${i % 2 ? '#fff' : D.light}"><span>${esc(x.issue)}</span><span class="small" style="text-align:right">${n(x.pro)} : ${n(x.anti)}</span>
<span style="position:relative;height:14px"><i style="position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:#94a3b8"></i><i style="position:absolute;${x.net >= 0 ? 'left:50%' : `left:${50 - wv}%`};width:${wv}%;top:1px;bottom:1px;background:${x.net >= 0 ? D.green : D.red};border-radius:2px"></i>
<b style="position:absolute;top:0;font-size:8.5px;line-height:14px;${x.net >= 0 ? `left:calc(${50 + wv}% + 4px)` : `right:calc(${50 + wv}% + 4px)`}">${signed(x.net)}</b></span></div>`;
    }).join('');
    const movers = arr(data?.topics).filter((x) => x.n >= 20 && x.share_prev !== null && x.share_now !== null && x.topic !== 'Governance & Administration')
        .sort((a, b) => Math.abs(b.share_now - b.share_prev) - Math.abs(a.share_now - a.share_prev)).slice(0, 5);
    const dmax = Math.max(1, ...movers.map((x) => Math.max(x.share_now, x.share_prev))) * 1.1;
    const dumb = movers.map((x) => {
        const a = (100 * x.share_prev) / dmax; const b = (100 * x.share_now) / dmax; const up = x.share_now >= x.share_prev;
        const col = up ? (x.net !== null && x.net < 0 ? D.red : D.green) : (x.net !== null && x.net < 0 ? D.red : D.slate);
        return `<div style="display:grid;grid-template-columns:120px 1fr;align-items:center;gap:8px;margin:11px 0;font-size:9.3px"><span>${esc(x.topic)}</span><span style="position:relative;height:14px"><i style="position:absolute;left:0;right:0;top:7px;height:1px;background:${D.line}"></i>
<i style="position:absolute;left:${Math.min(a, b)}%;width:${Math.abs(b - a)}%;top:5px;height:4px;background:${col};opacity:.45"></i>
<i style="position:absolute;left:calc(${a}% - 5px);top:2px;width:10px;height:10px;border-radius:50%;background:#fff;border:2px solid ${D.grey}"></i><i style="position:absolute;left:calc(${b}% - 6px);top:1px;width:12px;height:12px;border-radius:50%;background:${col}"></i>
<b style="position:absolute;left:calc(${b}% - 12px);top:14px;font-size:8px;color:${col}">${pctTxt(x.share_now)}</b><span style="position:absolute;left:calc(${a}% - 12px);top:-11px;font-size:7.5px;color:${D.slate}">${pctTxt(x.share_prev)}</span></span></div>`;
    }).join('');
    const praised = arr(data?.themes).filter((x) => x.net !== null && x.net >= 50 && x.pro + x.anti >= 10).sort((a, b) => (b.pro + b.anti) - (a.pro + a.anti));
    const worst = mood.filter((x) => x.net < 0 && x.anti >= 10).sort((a, b) => b.anti - a.anti).slice(0, 3);
    P({ kick: '06 · Issues: what is praised, what is criticised, what is moving', title: `${andList(praised.slice(0, 3).map((x) => x.label.split(' /')[0])) || 'Delivery'} win praise; ${andList(worst.map(inSent)) || 'little'} draw fire`,
        sub: 'Mood on each issue among ordinary people, and how each topic’s share of the conversation moved since last month.',
        body: `<div class="g" style="grid-template-columns:1.25fr 1fr"><div class="card"><h3>Net mood by issue</h3><div class="cs">−100 all critical, +100 all supportive · each public post counted once, under its main issue · posts for : against</div>${divRows}</div>
<div class="g" style="grid-template-rows:auto auto"><div class="card"><h3>Topic trend vs last month</h3><div class="cs">Share of all posts naming ${who} · ○ last month ● this month</div>${dumb}</div>
${praised.length ? `<div class="card"><h3>What the public rewards</h3><div class="cs">Themes matched on post text, mood among ordinary people</div>${hbars(praised.map((x) => ({ label: esc(x.label), v: x.net, txt: `${signed(x.net)} (${n(x.pro)} : ${n(x.anti)})`, color: D.green })), { lw: 140, max: 100 })}</div>` : ''}</div></div>`,
        imp: `Emphasise ${praised.slice(0, 4).map((x) => x.label.split(' /')[0].toLowerCase()).join(', ') || 'delivery'}. Solve, rather than answer, ${worst.filter((x) => x.kind === 'demand').map(inSent).join(' and ') || 'the demands'}; on ${worst.filter((x) => x.kind !== 'demand').map(inSent).join(' and ') || 'allegations'}, answer specific claims with facts, not a general denial.` });

    /* ── 7. deep dives ── */
    const pick = [];
    const byName = (nm) => F.issues.find((x) => x.issue === nm);
    if (F.g0 && byName(F.g0.issue)) pick.push(byName(F.g0.issue));
    if (F.paddy && !pick.includes(F.paddy)) pick.push(F.paddy);
    F.issues.filter((x) => !pick.includes(x) && x.issue !== 'Elections & Politics' && (x.status === 'New' || x.status === 'Rising' || x.net === null || x.net < 0)).slice(0, 3 - pick.length).forEach((x) => pick.push(x));
    const card7 = (x) => {
        const sv0 = issueSev(x); const sev = [sv0[0], { c: 'red', h: 'amber', m: 'grey', l: 'grey' }[sv0[1]]];
        const off2 = F.linked(x.issue);
        return `<div class="card"><div style="display:flex;align-items:center;gap:7px"><h3 style="font-size:13px">${esc(x.issue)}</h3>${chip(sev[0], sev[1])}</div>
<div style="display:flex;height:8px;margin:7px 0 3px;border-radius:2px;overflow:hidden"><div style="flex:${x.public_pro || 0.01};background:${D.green}"></div><div style="flex:${x.public_anti || 0.01};background:${D.red}"></div></div>
<div style="font-size:9.5px"><b style="color:${D.green}">${n(x.public_pro)} supportive</b> · <b style="color:${D.red}">${n(x.public_anti)} critical</b> public posts${x.by_voice.opposition || x.by_voice.media ? ` <span class="small">(+${n(x.by_voice.opposition)} opposition, ${n(x.by_voice.media)} media)</span>` : ''}</div>
<dl class="kv">${x.kind === 'demand' && x.quote ? `<dt>Raising</dt><dd>“${esc(clipT(x.quote.text, 120))}” <span class="small">— ${esc(x.quote.account)}</span></dd>` : ''}
<dt>Driven by</dt><dd>${x.concentrated ? `Concentrated: 3 accounts wrote ${n(x.top3_posts)} of ${n(x.critical)} critical posts (${arr(x.top_accounts).map((a) => esc(a.name)).join(', ')}).` : `Broad: ${n(x.accounts)} accounts${arr(x.top_accounts)[0] ? `; most active ${esc(x.top_accounts[0].name)} (${n(x.top_accounts[0].n)})` : ''}.`}</dd>
<dt>Trend</dt><dd>${spark(x.weekly)} <span class="small">${esc(trendTxt(x, v.trend.bucket_days))}</span></dd>
<dt>Offline</dt><dd>${off2.length ? off2.map((o) => `${esc(o.label)}: ${n(o.n)} headlines (${n(o.critical)} critical), latest ${esc(dm(o.last))}`).join('; ') : 'No linked news thread.'}</dd>
<dt>Where</dt><dd>${arr(x.districts).length ? arr(x.districts).map((d) => `${esc(d.name)} (${n(d.n)})`).join(', ') : 'Not located'}</dd>
<dt>Response</dt><dd>${x.kind === 'demand' ? `${esc(x.owner)}: one dated statement${x.concentrated ? '; meet those leading it' : ''}${/paddy/i.test(x.issue) ? '; daily procurement figures and a complaint loop' : ''}.` : `${esc(x.owner)}: answer specific claims with facts.`}</dd></dl></div>`;
    };
    P({ kick: '07 · Issue deep dives', title: `${pick.length === 3 ? 'Three' : n(pick.length)} issues to watch`,
        sub: 'What people are raising, who is driving it, where it is heading, and the response. Trend counts all critical posts on the issue, incl. opposition and media.',
        body: `<div class="g" style="grid-template-columns:repeat(${Math.max(1, pick.length)},1fr)">${pick.map(card7).join('')}</div>`,
        imp: (() => { const k = pick.filter((x) => x.kind === 'demand').length; return `${k} of the ${pick.length} ${k === 1 ? 'is a demand' : 'are demands'} that a meeting and a dated statement can settle; the rest need facts on specific claims. Left alone, they become the opposition's agenda.`; })() });

    /* ── 8. home ground ── */
    const h = v.home;
    if (h) {
        const acsBy = Object.fromEntries(arr(h.acs).map((a) => [a.name, a]));
        const own = String(h.constituency || '').toUpperCase();
        const board = arr(v.districts?.board); const rank = board.findIndex((x) => x.name === h.district) + 1;
        const homeNews = arr(h.news?.latest);
        const happened = [...homeNews.filter((x) => x.side === 'anti').slice(0, 2), ...homeNews.filter((x) => x.side !== 'anti')].slice(0, 4)
            .sort((a, b) => new Date(b.date) - new Date(a.date));
        const geoD = arr(data?.geography?.districts);
        const hot = arr(st.hotspots);
        const homeBody = `<div class="g" style="grid-template-columns:1fr 1.05fr 1.05fr">
<div class="g" style="grid-template-rows:auto 1fr">
<div class="card warm"><h3>${esc(h.district)} district and ${esc(titleCase(h.constituency || ''))}</h3><div class="cs">${esc(h.mla ? `MLA: ${h.mla}` : '')}${h.lok_sabha ? ` · ${esc(h.lok_sabha)} Lok Sabha` : ''} · ${esc(h.district)} district</div>
<div class="g" style="grid-template-columns:1fr 1fr 1fr;gap:6px"><div><div class="big" style="font-size:24px">${n(h.n)}</div><div class="lbl">all posts located to ${esc(h.district)} district${rank ? `, ${rank}${rank === 1 ? 'st' : rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th'} of ${n(board.length)}` : ''}</div></div>
<div><div class="big" style="font-size:24px">${n(h.constituency_n)}</div><div class="lbl">located in ${esc(titleCase(h.constituency || ''))} itself</div></div>
<div><div class="big" style="font-size:24px;color:${h.net >= 20 ? D.green : h.net <= -20 ? D.red : D.amber}">${signed(h.net)}</div><div class="lbl">mood, all posts located to ${esc(h.district)} (${n(h.pro)} : ${n(h.anti)})${h.prev_net !== null ? `, was ${signed(h.prev_net)}` : ''}</div></div></div></div>
<div class="card"><h3>${esc(h.district)} constituencies</h3><div class="cs">Posts located to each seat · colour = mood</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center">${choro(h.map, arr(h.map?.acs).map((a) => ({ ...a, name: String(a.name).toUpperCase() })), (nm) => acsBy[nm]?.net ?? null, (nm) => `${titleCase(nm)} ${n(acsBy[nm]?.n || 0)}`, { highlight: own })}
<div>${arr(h.acs).map((a) => `<div style="font-size:9.5px;margin:4px 0"><b${a.name === own ? ` style="color:${D.gold}"` : ''}>${esc(titleCase(a.name))}</b>${a.name === own ? ' (Deputy CM)' : ''}<br/><span class="small">${n(a.n)} posts · ${a.net === null ? 'too few took a side' : `mood ${signed(a.net)} (${n(a.pro)} : ${n(a.anti)})`}</span></div>`).join('')}${h.n > arr(h.acs).reduce((a2, a) => a2 + a.n, 0) ? `<div class="small">${n(h.n - arr(h.acs).reduce((a2, a) => a2 + a.n, 0))} more posts located to the district, not to a seat</div>` : ''}</div></div></div></div>
<div class="card"><h3>What happened at home</h3><div class="cs">${n(h.news?.n || 0)} headlines naming ${esc(titleCase(h.constituency || h.district))}: ${n(h.news?.pro || 0)} favourable, ${n(h.news?.anti || 0)} critical · amounts as each outlet published them</div>
${happened.map((x) => `<div style="border-bottom:1px solid ${D.line};padding:5px 0"><div style="display:flex;justify-content:space-between;gap:6px"><b style="font-size:9.5px">${esc(dm(x.date))} · ${esc(x.source || '')}</b>${x.side === 'anti' ? chip('Complaint', 'red') : x.side === 'pro' ? chip('Positive', 'green') : chip('News', 'grey')}</div><div style="font-size:9.3px;line-height:1.45">${esc(clipT(x.title, 130))}</div></div>`).join('')}
${arr(h.top_posts)[0] ? `<div class="small" style="margin-top:5px">Most-engaged post from ${esc(h.district)}: ${esc(h.top_posts[0].account)}, ${n(h.top_posts[0].engagement)} engagements.</div>` : ''}</div>
<div class="card"><h3>Districts with the most posts naming ${who}</h3><div class="cs">Posts naming the Deputy CM only (the home card counts all located posts) · bar = posts · colour = mood · faded = fewer than 15 posts took a side</div>
${hbars(geoD.map((d) => ({ label: d.name === h.district ? `<b>${esc(d.name)} (home)</b>` : esc(d.name), v: d.n, txt: `${n(d.n)} · ${d.net === null ? '—' : signed(d.net)}`, color: d.net === null ? D.grey : d.net >= 20 ? D.green : d.net <= -20 ? D.red : D.amber, faded: d.sided < 15 })), { lw: 112 })}
${hot.map((x) => `<div style="border-top:1px solid ${D.line};margin-top:6px;padding-top:5px"><div style="display:flex;justify-content:space-between"><b style="font-size:10px">${esc(x.name)} · ${n(x.anti)} of ${n(x.sided)} public posts critical</b>${chip('Check', 'red')}</div>
<div class="small" style="font-size:9px">From ${n(x.accounts)} accounts${x.top_account && x.top_account.n >= 2 ? `, ${n(x.top_account.n)} by ${esc(x.top_account.name)}` : ''}; a small sample. Ask the Collector for a one-page note.</div></div>`).join('')}</div></div>`;
        const comp2 = homeNews.find((x) => x.side === 'anti');
        P({ kick: `08 · Home ground: ${titleCase(h.constituency || h.district)} and the districts`, title: `${esc(h.district)} is ${leaningOf(h.net) || 'mixed'} (${signed(h.net)})${hot[0] ? `; ${esc(hot[0].name)} is the district to check` : ''}`,
            sub: `${esc(s.name ? 'The Deputy CM' : 'The leader')}’s constituency, ${esc(titleCase(h.constituency || ''))} (${esc(h.district)} district), and district-wise sentiment about ${who}.`, body: homeBody,
            imp: `${esc(h.district)} is secure online (district mood ${signed(h.net)}${h.prev_net !== null ? `, up from ${signed(h.prev_net)}` : ''}); ${esc(titleCase(h.constituency || ''))} itself is favourable on a small base (${(() => { const k = arr(h.acs).find((a) => a.name === String(h.constituency || '').toUpperCase()); return k ? `${signed(k.net)}, ${n(k.pro)} : ${n(k.anti)}` : '—'; })()}).${comp2 ? ` The home complaint in the news: “${esc(clipT(comp2.title, 80))}” — have the Collector respond by ${esc(addDays(asOf, 4))}.` : ''}` });
    }

    /* ── 9. district map ── */
    const dv = v.districts;
    if (dv?.map) {
        const byD = Object.fromEntries(arr(dv.board).map((x) => [x.name, x]));
        const watchAll = arr(dv.board).filter((x) => x.sided >= 10 && x.net !== null && x.net < 30).sort((a, b) => a.net - b.net);
        const watch = watchAll.slice(0, 7);
        const topN = new Set(arr(dv.board).slice(0, 6).map((x) => x.name).concat(watch.map((x) => x.name)));
        P({ kick: '09 · Where the issues are', title: watch.length ? `${n(watchAll.length)} districts are below +30; the worst: ${andList(watch.slice(0, 3).map((x) => esc(x.name)))}` : 'No district leans critical',
            sub: `Mood towards the government in every district, from all ${n(dv.tagged)} located posts (not only those naming the Deputy CM).`,
            body: `<div class="g" style="grid-template-columns:0.82fr 1.18fr"><div class="card" style="height:113mm"><h3>Public mood by district</h3><div class="cs">Ordinary people who took a side · colours as on the SAGA dashboard</div>
<div style="height:88mm">${choro(dv.map, arr(dv.map.districts), (nm) => (byD[nm] && byD[nm].sided >= 5 ? byD[nm].net : null), (nm) => (topN.has(nm) ? nm.split('-')[0] : null))}</div>${moodLegend()}</div>
<div class="card"><h3>Areas to watch</h3><div class="cs">The worst ${n(watch.length)} of ${n(watchAll.length)} districts with 10+ public posts that took a side and mood below +30 · issue counts are critical posts</div>
<table class="t"><thead><tr><th>District</th><th>Posts</th><th>Mood (for : against)</th><th>Critical posts</th><th>Main issue raised</th><th>Most active critic</th></tr></thead><tbody>
${watch.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${n(x.n)}</td><td><b style="color:${x.net <= -20 ? D.red : D.amber}">${signed(x.net)}</b> <span class="small">(${n(x.pro)} : ${n(x.anti)})</span></td><td>${n(x.critical)}</td><td>${x.issue ? `${esc(x.issue.name)} (${n(x.issue.n)})` : '—'}</td><td>${x.critic ? `${esc(x.critic.name)} (${n(x.critic.n)})` : '—'}</td></tr>`).join('')}</tbody></table>
<div class="small" style="margin-top:6px">Critical posts include ordinary people, opposition and media accounts. District located for ${pctTxt(pct1(dv.tagged, dv.total))} of all posts.</div></div></div>`,
            imp: watch.length ? `${watch.slice(0, 2).map((x) => `${esc(x.name)} (${signed(x.net)}, main issue ${esc(x.issue?.name || 'politics')})`).join(', ')}: brief the district teams on what is being raised before the session.` : 'No district needs a special brief this month.' });
    }

    /* ── 10. timeline ── */
    const daily = arr(data?.daily); const peaks = arr(data?.peaks);
    const W = 760; const H = 170; const L = 26; const B = 22; const Tp = 46; const max = Math.max(1, ...daily.map((d) => d.n));
    const bw = (W - L) / Math.max(1, daily.length);
    const yv = (val) => H - B - ((H - B - Tp) * val) / max;
    const antiPeak = daily.slice().sort((a, b) => b.anti - a.anti)[0];
    const tl = `<svg viewBox="0 0 ${W} ${H}" width="100%">${daily.map((d, i) => {
        const x = L + i * bw;
        return `<rect x="${(x + 1.5).toFixed(1)}" y="${yv(d.n - d.anti).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${(H - B - yv(d.n - d.anti)).toFixed(1)}" fill="#2f4b7c"/><rect x="${(x + 1.5).toFixed(1)}" y="${yv(d.n).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${(yv(d.n - d.anti) - yv(d.n)).toFixed(1)}" fill="${D.red}"/>`;
    }).join('')}
${daily.map((d, i) => (i % 5 === 0 || i === daily.length - 1 ? `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 7}" font-size="8" text-anchor="middle" fill="${D.slate}">${esc(fmtDay(d.day))}</text>` : '')).join('')}
${peaks.slice(0, 3).map((p, k) => { const i = daily.findIndex((d) => d.day === p.day); if (i < 0) return ''; const x = L + i * bw + bw / 2; const yy = 12 + k * 11; return `<line x1="${x}" y1="${yy + 3}" x2="${x}" y2="${yv(p.n) - 2}" stroke="${D.navy}" stroke-width="0.8"/><text x="${x - 3}" y="${yy}" font-size="8" font-weight="700" text-anchor="end" fill="${D.navy}">${esc(fmtDay(p.day))} · ${n(p.n)} posts · ${esc(clipT(p.trigger?.account, 26))}</text>`; }).join('')}</svg>
<div class="legend"><span><i style="background:#2f4b7c"></i>posts naming ${who}</span><span><i style="background:${D.red}"></i>of which critical</span></div>`;
    const coming = F.cal.concat(F.work.filter((x) => x.critical >= 5)).slice(0, 4);
    P({ kick: '10 · Timeline', title: 'What moved the conversation, and what is coming', sub: 'Posts per day this month, with the peaks and the developments the news says are ahead.',
        body: `<div class="card"><h3>Posts per day</h3><div class="cs">Peaks labelled with the account behind the most-engaged post that day</div>${tl}</div>
<div class="g" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px">
<div class="card"><h3 style="color:#2f4b7c">What drove the peaks</h3>${peaks.slice(0, 3).map((p) => `<div class="hi"><b>${esc(fmtDay(p.day))}</b> (${n(p.n)} posts, ${p.ratio}× normal): ${esc(clipT(p.trigger?.text, 90))} <span class="small">— ${esc(p.trigger?.account || '')}</span></div>`).join('')}
${antiPeak ? `<div class="hi">Critics showed up most on <b>${esc(fmtDay(antiPeak.day))}</b> (${n(antiPeak.anti)} critical posts).</div>` : ''}</div>
<div class="card"><h3 style="color:${D.red}">Coming up, and still open</h3>${coming.map((x) => `<div class="hi"><b>${esc(x.label)}</b> <span class="small">(${n(x.n)} headlines)</span>: “${esc(clipT(x.latest[0]?.title, 95))}” <span class="small">— ${esc(x.latest[0]?.source || '')}, ${esc(dm(x.latest[0]?.date))}</span></div>`).join('')}</div>
<div class="card"><h3 style="color:${D.gold}">Read with care</h3><div class="hi">This brief covers ${esc(fmtDate(w.from))} – ${esc(fmtDate(w.to))}; events after ${esc(fmtDay(arr(data?.daily).slice(-1)[0]?.day))} fall in next month's brief.</div>
<div class="hi">Peaks follow events; a peak is attention, not approval. Mood on the busiest day was ${signed(peaks[0]?.pub_net)}.</div></div></div>`,
        imp: `${F.cal.length ? `${F.cal.map((x) => esc(x.label)).join(' and ')} ${F.cal.length > 1 ? 'are' : 'is'} in the news. ` : ''}Settle the workforce issues before the session, so it is about the government's agenda, not the employees'.` });

    /* ── 11. action plan ── */
    const actRows = planRows(data, F, asOf, decisions).map((r) => [r.action, r.area, r.owner, r.by, r.pri]);
    const priChip = (p) => chip(p, p === 'DECIDE TODAY' ? 'red' : p === 'OPPORTUNITY' ? 'green' : 'amber');
    const howRead = `<div class="card" style="border-left:4px solid #2563eb"><h3 style="color:#2563eb">How to read this plan</h3>${planNote(data, F, asOf).map((x) => `<div style="font-size:9.2px;line-height:1.45;margin:3px 0">• ${esc(x)}</div>`).join('')}</div>`;
    const about = `<div class="card"><b>About this brief.</b> <span style="font-size:9px">Sources, ${esc(fmtDate(w.from))} – ${esc(fmtDate(w.to))}: ${n(t.mentions)} social posts (${esc(arr(data?.platforms).map((p) => p.name).join(', '))}) and ${n(data?.news?.n || 0)} news headlines (RSS feeds) naming ${who}, via JSP Political Watch; offline developments from ${n(arr(data?.news_watch).reduce((a, x) => a + x.n, 0))} statewide headlines in the same period. Data up to ${esc(fmtIst(asOf))}. Classifier-flagged posts are checked by hand${opts.includeEvidence === false ? '' : ' (evidence log annexed)'}. No government, survey or polling data.</span></div>`;
    const draft = F.g0 && F.g0.kind === 'demand' ? `<div class="card"><h3>Draft line for action 1</h3><div class="cs">Department to confirm facts before release</div>
<div style="font-size:12px;line-height:1.7">सरकार इस मांग को गंभीरता से ले रही है। विभाग संबंधित संगठनों से चर्चा कर [तिथि] तक स्थिति स्पष्ट करेगा।</div>
<div class="small" style="font-size:9px;margin-top:4px">The government is taking this demand seriously. The department will consult the associations concerned and set out its position by [date].</div></div>` : '';
    P({ kick: '11 · Action plan', title: 'Decisions for today, and the next 7 days', sub: `Each action has a lead owner and a date. Dates count from the report date, ${fmtDate(asOf)}.`,
        body: `<div class="g" style="grid-template-columns:1.65fr 1fr"><table class="t"><thead><tr><th>#</th><th>Action</th><th>Area</th><th>Owner</th><th>By</th><th>Priority</th></tr></thead><tbody>
${actRows.map((r, i) => `<tr><td><b>${i + 1}</b></td><td>${esc(r[0])}</td><td class="small">${esc(r[1])}</td><td>${esc(r[2])}</td><td><b>${esc(r[3])}</b></td><td>${priChip(r[4])}</td></tr>`).join('')}</tbody></table>
<div class="g" style="grid-template-rows:auto auto auto;align-content:start">${howRead}${draft}${about}</div></div>` });

    /*
     * opts.short: the short brief (cover, who is criticising, goodwill,
     * home ground, action plan) from the same slides; section numbers are dropped.
     */
    const SHORT = /^(03|05|08|11) · /;
    const keep = opts.short ? specs.filter((o) => !o.kick || SHORT.test(o.kick)) : specs;
    const pages = keep.map((o, i) => slide(data, i + 1, opts.short && o.kick ? { ...o, kick: o.kick.replace(/^\d+ · /, '') } : o));

    /* ── annex: evidence log ── */
    const fl = data?.flagged;
    if (!opts.short && opts.includeEvidence !== false && fl && arr(fl.evidence).length) {
        pages.push(`<section class="pg flow"><div class="kick">Annex · Evidence log</div><h1>All ${n(fl.total)} classifier-flagged posts</h1><div class="sub">${n(fl.critical)} flagged for threats or violence (listed first), then ${n(fl.total - fl.critical)} for hate, abuse or misinformation, by engagement. Classifier flags for checking by hand, not confirmed threats.</div>
<div class="log"><table class="t"><thead><tr><th>#</th><th>Date</th><th>Platform</th><th>Account</th><th>Flag</th><th>Eng.</th><th>Post and link</th></tr></thead><tbody>
${arr(fl.evidence).map((e, i) => `<tr><td>${i + 1}</td><td style="white-space:nowrap">${esc(dm(e.date))}</td><td>${esc(e.platform)}</td><td>${esc(e.account)}<br/><span class="small">${esc(e.voice || '')}</span></td><td>${chip(e.severity, e.severity === 'High' ? 'red' : 'amber')} <span class="small">${esc(e.category)}</span></td><td>${n(e.engagement)}</td><td>${esc(e.text)}${e.url ? ` <a href="${esc(e.url)}">link</a>` : ''}</td></tr>`).join('')}</tbody></table></div></section>`);
    }

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${esc(`${reportNameOf(data, opts)}: Executive Brief — ${fmtDate(w.to)}`)}</title><style>${DECK_CSS}</style></head><body>${pages.join('\n')}</body></html>`;
};

/* ═════════════════════ Deputy CM BRIEF (3 pages, portrait) ═════════════════════ */
/*
 * The CMO's 3-page brief, in the house report style (Brand
 * Intelligence Report: navy and orange, two-line headlines, thin-rule tables).
 * Every page carries charts the reader can take in at a glance:
 *
 *   1 the month at a glance: headline figures against last month, the mood
 *     gauge, mood week by week against last month, findings, decisions
 *   2 what drives the mood: issue tracker (support vs criticism, trend,
 *     who, where, severity), who is behind the criticism, workforce disputes
 *     in the news, the Deputy CM against opposition leaders, what people praise
 *   3 home ground and the state: Pithapuram / Kakinada map and figures, home
 *     issues and headlines, the district map, areas to watch, action plan
 *
 * Same payload and derivations as the landscape brief (deckFacts,
 * deckDecisions), so the two never disagree. Deadlines count from the day
 * the brief is prepared (opts.today), not from the data cut-off.
 */
const B3 = { navy: '#0f2747', navy2: '#16345f', orange: '#f26a21', ink: '#0f172a', grey: '#64748b', rule: '#d9dfe8', soft: '#f3f6fa',
    green: '#1f9d6b', red: '#d64545', amber: '#d97706' };
const BRIEF3_CSS = `
@page{size:210mm 297mm;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:'Inter','Noto Sans Telugu','Noto Sans Devanagari',Arial,sans-serif;color:${B3.ink};font-size:10.2px;line-height:1.5;font-feature-settings:'calt' 0,'case' 0}
.p{width:210mm;height:297mm;position:relative;overflow:hidden;padding:11mm 13mm 0;break-after:page;page-break-after:always}
.p:last-child{break-after:auto;page-break-after:auto}
.band{background:radial-gradient(circle at 88% 20%,#1d4f8f 0%,#13305a 45%,#0b1d3a 100%);color:#fff;margin:-11mm -13mm 0;padding:8mm 13mm 6mm}
.top{display:flex;justify-content:space-between;align-items:center;font-size:7.6px;letter-spacing:.22em;color:${B3.grey};text-transform:uppercase}
.top b{color:${B3.orange};font-weight:700}.top span:last-child{color:${B3.navy};font-weight:700}
.eyebrow{display:flex;align-items:center;gap:7px;font-size:7.6px;letter-spacing:.24em;font-weight:700;color:${B3.navy};text-transform:uppercase;margin:4.5mm 0 1.5mm}
.eyebrow:before{content:'';width:16px;height:3px;background:${B3.orange}}
h1.hd{font-size:27px;line-height:1.05;font-weight:800;letter-spacing:-.6px;margin:0 0 2mm;color:${B3.navy}}
h1.hd em{font-style:normal;color:${B3.orange};display:block}
.lede{font-size:10px;color:#475569;line-height:1.5;margin:0 0 4mm}
.g{display:grid;gap:3.5mm}
.card{border:1px solid ${B3.rule};border-radius:3px;padding:3.5mm 4mm;break-inside:avoid}
.card h3{font-size:12.5px;font-weight:800;color:${B3.navy};margin:0}
.card .cs{font-size:8.8px;color:${B3.grey};margin:0.5mm 0 2.5mm}
.dark{background:${B3.navy};color:#fff;border:0}
.dark h3{color:#fff}.dark .cs{color:#9fb1c9}
.fc{display:grid;grid-template-columns:8mm 1fr;gap:1mm;padding:2.6mm 0;border-top:1px solid ${B3.rule}}
.fc .n{font-size:17px;font-weight:800;color:${B3.orange};line-height:1.1}
.fc b{display:block;font-size:11.2px;color:${B3.navy};line-height:1.3;margin-bottom:.6mm}
.fc span{font-size:9.8px;color:#475569;line-height:1.5}
.nb{background:${B3.navy2};color:#dbe4f0;border-radius:2px;padding:3.2mm 3.8mm;font-size:9.6px;line-height:1.5}
.nb b{display:block;color:${B3.orange};font-size:11.4px;margin-bottom:1mm;line-height:1.3}
.nb i{display:block;font-style:normal;color:#9fb1c9;font-size:8.6px;margin-top:1.5mm}
table.bt{width:100%;border-collapse:collapse;font-size:9.5px}
table.bt th{font-size:7.5px;letter-spacing:.12em;text-transform:uppercase;color:${B3.grey};font-weight:600;text-align:left;padding:0 4px 3px;border-bottom:1.5px solid ${B3.navy};vertical-align:bottom}
table.bt td{padding:5px 4px;border-bottom:1px solid ${B3.rule};vertical-align:middle;line-height:1.35}
table.bt td.r,table.bt th.r{text-align:right;white-space:nowrap}
.sev{display:inline-block;font-size:7.8px;font-weight:700;padding:1px 5px;border-radius:9px;white-space:nowrap}
.sev.c{background:#fde2e2;color:#b42318}.sev.h{background:#ffedd5;color:#c2410c}.sev.m{background:#fef3c7;color:#a16207}.sev.l{background:#eef2f6;color:#475569}.sev.g{background:#dcf3e8;color:#167a52}
.note{background:${B3.soft};border-left:3px solid ${B3.orange};padding:2.8mm 3.8mm;font-size:9.4px;color:#334155;line-height:1.5}
.foot{position:absolute;left:13mm;right:13mm;bottom:7mm;display:flex;justify-content:space-between;align-items:center;font-size:8px;color:${B3.grey};border-top:1px solid ${B3.rule};padding-top:2mm}
.foot b{background:${B3.navy};color:#fff;font-size:8px;padding:1px 6px;border-radius:2px}
.hb{display:grid;grid-template-columns:var(--lw,110px) 1fr;align-items:center;gap:5px;margin:3.4px 0;font-size:9.4px}
.hb .tr{position:relative;height:12px}
.hb .tr i{position:absolute;left:0;top:0;bottom:0;border-radius:2px}
.hb .tr span{position:absolute;top:0;font-size:8.8px;font-weight:700;color:${B3.ink};white-space:nowrap;line-height:12px}
.legend{display:flex;flex-wrap:wrap;gap:8px;font-size:7.4px;color:${B3.grey};margin-top:2mm}
.legend i{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:3px;vertical-align:-1px}
.kpi{font-size:25px;font-weight:800;line-height:1.05}
.kl{font-size:8.8px;line-height:1.4}
table.bt.tight td{padding:3px 4px}
.pn{display:flex;height:10px;border-radius:2px;overflow:hidden;min-width:70px}
`;

export const buildCmBrief3Html = (data, opts = {}) => {
    const F = deckFacts(data);
    const { t, v, st } = F;
    const s = data?.subject || {}; const w = data?.window || {};
    const today = new Date(opts.today || data?.data_as_of || data?.generated_at || Date.now());
    const todayIso = today.toISOString();
    const paddyMonth = !!F.paddy || (F.rising && /agri/i.test(F.rising.topic) && arr(data?.themes).some((x) => /paddy/i.test(x.label)));
    const decisions = deckDecisions({ ...data, data_as_of: todayIso }, F)
        .map((d) => (paddyMonth && F.rising && d.title === F.rising.topic ? { ...d, title: 'Paddy procurement' } : d));
    const sc = Object.fromEntries(arr(data?.scorecard).map((r) => [r.key, r]));
    const mv = t.public_net !== null && t.prev_public_net !== null && t.prev_public_net !== undefined ? t.public_net - t.prev_public_net : null;
    const name = s.name ? `Shri ${s.name}` : data?.state || '';
    const period = `${fmtDate(w.from)} – ${fmtDate(w.to)}`;
    const toD = new Date(new Date(w.to).getTime() + IST_OFFSET_MS);
    const month = `${MONTHS[toD.getUTCMonth()]} ${toD.getUTCFullYear()}`;
    const footer = (pg) => `<div class="foot"><span>JSP Political Watch · Leader Perception Brief · ${esc(name)} · ${esc(month)} · Confidential</span><b>${String(pg).padStart(2, '0')}</b></div>`;
    const top = (sec, label) => `<div class="top"><span><b>${esc(sec)}</b>&nbsp;&nbsp;${esc(label)}</span><span>JSP Political Watch</span></div>`;
    const pct0 = (a, b) => (b ? Math.round((100 * a) / b) : 0);
    const delta = (d, unit = '', better = 'up') => (d === null || d === undefined ? '' : `<span style="color:${(better === 'up' ? d >= 0 : d <= 0) ? '#5fd3a0' : '#ff9b8a'};font-weight:700">${d >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 10) / 10)}${unit}</span>`);
    const g0 = F.g0; const r = F.rising; const h = v.home; const hot = arr(st.hotspots)[0];
    const GW = gwFacts(data); const SF = schemeFacts(data); const C3 = cmpFacts(data, F);

    /* ── page 1: the month at a glance ── */
    const tiles = [
        [signed(t.public_net), 'Public mood towards the Deputy CM', mv !== null ? `${delta(mv, ' pts')} on last month's average (${signed(t.prev_public_net)}).${C3.exitLo !== null && F.last ? ` Ended at ${signed(F.last.net)}; last month's last two blocks were ${C3.exitList}.` : ''}` : ''],
        F.slide ? [signed(F.last.net), `Last ${v.trend.bucket_days} days (${rangeTxt(F.last.from, F.last.to)})`, `<span style="color:#ff9b8a;font-weight:700">▼ from ${signed(F.peakEarlier)}</span> earlier in the month`]
            : F.dip ? [signed(F.last.net), `Last ${v.trend.bucket_days} days (${rangeTxt(F.last.from, F.last.to)}${data?.data_as_of && new Date(new Date(data.data_as_of).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10) === F.last.to ? `; ${fmtDay(F.last.to)} a part day` : ''})`, `<span style="color:#5fd3a0;font-weight:700">▲ recovered</span> from ${signed(F.dip.net)} mid-month`]
            : [pctTxt(sc.negative?.cur), 'Critical share of public posts', delta(sc.negative?.delta, ' pts', 'down')],
        GW ? [`${n(GW.cur.index)}<span style="font-size:13px;color:#9fb1c9"> /100</span>`, 'Goodwill Index', GW.delta === null ? '' : `${delta(GW.delta, ' pts')} on last month (${n(GW.prev.index)})`]
            : [`${pct0(t.pro, t.public_sided)}%`, 'Of people who took a side support the Deputy CM', `${n(t.pro)} of ${n(t.public_sided)} public posts`],
        data?.news ? [`${pct0(data.news.pro, data.news.n)}%`, 'News headlines favourable (RSS feeds)', `${n(data.news.pro)} of ${n(data.news.n)}; ${n(data.news.anti)} critical`] : null,
        sc.sov ? [pctTxt(sc.sov.cur), `Share of voice vs ${arr(data?.peers).length} opposition leaders`, `${delta(sc.sov.delta, ' pts')} on last month`] : null,
    ].filter(Boolean).slice(0, 4);
    const band = `<div class="band">
<div style="display:flex;justify-content:space-between;align-items:center">
<div style="display:flex;align-items:center;gap:8px"><div style="width:34px;height:34px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center"><img src="${BCSS_MARK}" alt="" style="height:23px"/></div>
<div style="font-size:9px;line-height:1.3;color:#dbe4f0">JSP<br/>Political Watch</div></div>
<div style="text-align:right;font-size:7.6px;letter-spacing:.22em;line-height:1.8"><span style="color:#c7d2e2">LEADER PERCEPTION BRIEF · CONFIDENTIAL</span><br/><b style="color:${B3.orange}">${esc(month.toUpperCase())}</b></div></div>
<div style="display:inline-block;background:${B3.orange};color:#fff;font-weight:800;font-size:9px;letter-spacing:.08em;padding:1.6mm 3mm;margin:6mm 0 3mm">JSP Political Watch · PREPARED FOR THE DEPUTY Deputy CM</div>
<div style="font-size:29px;line-height:1.03;font-weight:800;letter-spacing:-.9px">How Andhra Pradesh sees its <span style="color:${B3.orange}">Deputy Chief Minister.</span></div>
<div style="font-size:9.6px;color:#c7d2e2;margin:2.5mm 0 5mm">${esc(name)} · ${esc(period)} (${n(w.days)} days, data up to ${esc(fmtIst(data?.data_as_of))}) · ${n(t.mentions)} posts and ${n(data?.news?.n || 0)} news headlines naming the Deputy CM</div>
<div style="display:grid;grid-template-columns:repeat(${tiles.length},1fr);border:1px solid #3a5784;border-radius:3px">${tiles.map((x, i) => `<div style="padding:3mm 3.2mm;${i < tiles.length - 1 ? 'border-right:1px solid #3a5784' : ''}"><div class="kpi"${i === 1 && F.slide ? ' style="color:#ff9b6b"' : ''}>${x[0]}</div><div class="kl" style="color:#dbe4f0;margin-top:1mm">${esc(x[1])}</div><div class="kl" style="color:#9fb1c9;margin-top:.6mm">${x[2]}</div></div>`).join('')}</div></div>`;
    const statusChip = data?.status === 'Critical' ? '<span class="sev c">CRITICAL</span>' : data?.status === 'Rising concern' ? `<span class="sev h">RISING CONCERN${F.slide ? ' · LATE SLIDE' : ''}</span>` : (F.dip && mv !== null && mv > 0 ? '<span class="sev g">UP OVERALL · DIPPED MID-MONTH</span>' : `<span class="sev g">STABLE${F.dip ? ' · RECOVERED' : ''}</span>`);
    const know = [
        F.slide ? [`A late slide to ${signed(F.last.net)}`, `${n(F.last.anti)} of the month's ${n(t.anti)} critical posts came in ${rangeTxt(F.last.from, F.last.to)}${F.lastIssue ? `, led by ${inSent(F.lastIssue)} (${n(F.lastIssue.weekly[F.lastIssue.weekly.length - 1])})` : ''}.`] : null,
        F.dip ? [`A dip to ${signed(F.dip.net)}, then recovery to ${signed(F.last.net)}`, `${n(F.dip.anti)} of the month's ${n(t.anti)} critical public posts came in ${rangeTxt(F.dip.from, F.dip.to)}${F.dipIssue && F.dipIssue.at ? `, led by ${inSent(F.dipIssue)} (${n(F.dipIssue.at)})` : ''}.`] : null,
        g0 ? [`${g0.issue}: the sharpest criticism`, `${n(g0.critical)} critical vs ${n(g0.supportive)} supportive${g0.concentrated ? `; 3 accounts wrote ${n(g0.top3_posts)}` : ''}${g0.hashtag ? `; ${n(g0.hashtag.n)} of the ${n(g0.critical)} carry ${g0.hashtag.tag}` : ''}.`] : null,
        F.work.length ? ['Labour and recruitment disputes in the news', (() => { const t2 = `${F.work.filter((x) => x.critical >= 5).slice(0, 3).map((x) => `${lc1(x.label)} (${n(x.n)} headlines)`).join(', ')} are in the news.`; return t2.charAt(0).toUpperCase() + t2.slice(1); })()] : null,
        r ? [paddyMonth ? 'Paddy is the next test' : `${r.topic} is rising`, `Farm talk ${pctTxt(r.share_prev)} → ${pctTxt(r.share_now)} of posts naming the Deputy CM; ordinary people favourable on ${farmMood(st)}${arr(r.attack_lines)[0] ? `, but ${r.attack_lines[0].account} is questioning readiness` : ''}.`] : null,
        h ? ['Home ground is secure', `${h.district} ${signed(h.net)} (was ${signed(h.prev_net)}); ${titleCase(h.constituency || '')} ${n(h.constituency_n)} posts, ${arr(h.acs).find((a) => a.name === String(h.constituency || '').toUpperCase())?.anti ? 'some' : 'none'} critical.`] : null,
    ].filter(Boolean).slice(0, 4);
    const p1 = `<section class="p">${band}
<div class="eyebrow">The month in brief</div>
<h1 class="hd">${leaningOf(t.public_net) === 'favourable' ? 'Favourable overall.' : 'A mixed month.'}<em>${F.slide ? 'Slipping in the last week.' : F.dip ? 'Recovered from a mid-month dip.' : 'Holding steady.'}</em></h1>
<div class="g" style="grid-template-columns:62mm 1fr">
<div class="card dark" style="text-align:center"><h3>Public mood towards the Deputy CM</h3><div class="cs">Public posts that took a side, −100 to +100</div>
<div style="background:#fff;border-radius:3px;padding:2mm 1mm 1mm">${gauge(t.public_net, t.prev_public_net)}</div>
<div style="margin:2.5mm 0 2mm">${statusChip}</div>
<div style="display:flex;justify-content:space-around"><div><div style="font-size:19px;font-weight:800;color:#5fd3a0">${n(t.pro)}</div><div class="kl" style="color:#9fb1c9">support</div></div><div><div style="font-size:19px;font-weight:800;color:#ff8a7a">${n(t.anti)}</div><div class="kl" style="color:#9fb1c9">criticise</div></div></div></div>
<div class="card"><h3>Mood in ${v.trend?.bucket_days}-day blocks</h3><div class="cs">Net among public posts that took a side · this month (solid) against last month (dashed)</div>${weekLines(v.trend)}
${F.slide ? `<div class="note" style="margin-top:1.5mm">The month's average (${signed(t.public_net)}) hides the end: block by block, mood ran ${F.tr.map((x) => signed(x.net)).join(' → ')}.</div>`
        : F.dip ? `<div class="note" style="margin-top:1.5mm">Compare direction, not exact points: coverage differed between the months, and last month's ${signed(t.prev_public_net)} leans to its busier first blocks.${C3.allRose ? ` Opposition leaders rose ${C3.more ? 'more' : 'too'} (${C3.peerTxt}): part of the lift is a wider shift.` : ''}</div>` : ''}</div></div>
<div class="g" style="grid-template-columns:1.05fr 1fr;margin-top:3mm">
<div><h3 style="font-size:11px;font-weight:800;color:${B3.navy};margin:0 0 1mm">What the Deputy CM should know</h3>${know.map(([b, x], i) => `<div class="fc"><div class="n">0${i + 1}</div><div><b>${esc(b)}</b><span>${esc(x)}</span></div></div>`).join('')}</div>
<div><h3 style="font-size:11px;font-weight:800;color:${B3.navy};margin:0 0 2mm">Decisions sought</h3><div class="g" style="gap:1.6mm">${decisions.map((d, i) => `<div class="nb"><b>${i + 1} · ${esc(d.title)}</b>${esc(d.action)}<i>${esc(d.owner)} · by ${esc(d.by)}</i></div>`).join('')}</div></div></div>
${footer(1)}</section>`;

    /* ── page 2: what drives the mood ── */
    const linkedNews = (issue) => F.linked(issue).map((o) => `${o.label} (${n(o.n)}, to ${dm(o.last)}${o.status && o.status !== 'Open' ? `; ${o.status.toLowerCase()}` : ''})`).join('; ');
    const tracker = (F.issues.filter((x) => x.net === null || x.net < 20).length >= 3 ? F.issues.filter((x) => x.net === null || x.net < 20) : F.issues).slice(0, 3).map((x) => {
        const sv = issueSev(x);
        const who2 = x.concentrated ? `Concentrated: 3 accounts wrote ${n(x.top3_posts)} of ${n(x.critical)} (about ${n(Math.round(x.top3_posts / 3))} each)` : `${n(x.accounts)} accounts${x.by_voice.opposition ? `, ${n(x.by_voice.opposition)} opposition post${x.by_voice.opposition === 1 ? '' : 's'}` : ''}`;
        return `<tr><td><b>${esc(x.issue)}</b>${linkedNews(x.issue) ? `<div style="font-size:8px;color:${B3.grey}">In the news: ${esc(linkedNews(x.issue))}</div>` : ''}</td>
<td><div class="pn"><div style="flex:${x.public_pro || 0.01};background:${B3.green}"></div><div style="flex:${x.public_anti || 0.01};background:${B3.red}"></div></div><div style="font-size:8.2px;color:${B3.grey};margin-top:1px">${n(x.public_pro)} for · ${n(x.public_anti)} against</div></td>
<td class="r"><b style="color:${x.net === null ? B3.grey : x.net >= 20 ? B3.green : x.net <= -20 ? B3.red : B3.amber}">${x.net === null ? '—' : signed(x.net)}</b></td>
<td>${spark(x.weekly, x.status === 'Easing' ? B3.green : B3.red, 50, 16)}<div style="font-size:8.2px;font-weight:700;color:${x.status === 'Rising' || x.status === 'New' ? B3.red : B3.grey}">${esc(trendTxt(x, v.trend.bucket_days))}</div></td>
<td>${esc(who2)}</td>
<td>${arr(x.districts).length ? arr(x.districts).slice(0, 2).map((d) => esc(d.name)).join(', ') : '<span style="color:#94a3b8">not located</span>'}</td>
<td><span class="sev ${sv[1]}">${sv[0]}</span></td></tr>`;
    }).join('');
    const op = st.opposition;
    const indiv = arr(v.critics).find((x) => x.voice === 'Public' && !arr(g0?.top_accounts).some((a) => a.name === x.name));
    const p2 = `<section class="p">${top('02 · Drivers', 'What drives the mood')}
<div class="eyebrow">Issues, critics and rivals</div>
<h1 class="hd">${g0 ? `${esc(g0.issue)} is the risk.` : 'Criticism is spread thin.'}<em>${paddyMonth ? 'Paddy is the test.' : 'The base is holding.'}</em></h1>
<div class="card"><h3>Issue tracker</h3><div class="cs">Mood among ordinary people · trend = all critical posts per 6-day block, incl. opposition and media · “peaked” = the wave has passed</div>
<table class="bt"><thead><tr><th>Issue</th><th style="width:21mm">Public: for vs against</th><th class="r">Mood</th><th style="width:36mm">Trend (6-day blocks)</th><th>Who is behind it</th><th>Where</th><th>Severity</th></tr></thead><tbody>${tracker}</tbody></table></div>
<div class="g" style="grid-template-columns:1fr 1fr;margin-top:2.5mm">
<div class="card"><h3>Who is behind the criticism</h3><div class="cs">The accounts and outlets leading it</div>
${g0 && g0.concentrated ? `<div style="margin-bottom:2.5mm"><span class="sev c">CONCENTRATED</span> <b>${esc(g0.issue)}</b>: ${arr(g0.top_accounts).map((a) => `${esc(a.name)} (${n(a.n)})`).join(', ')} wrote ${n(g0.top3_posts)} of ${n(g0.critical)} critical posts.</div>` : ''}
${indiv ? `<div style="margin-bottom:2.5mm"><span class="sev l">INDIVIDUAL</span> <b>${esc(indiv.name)}</b>: ${n(indiv.posts)} critical posts, ${n(indiv.engagement)} engagements${indiv.issue ? `, ${n(indiv.issue_n)} on ${esc(lc1(indiv.issue))}` : ''}.</div>` : ''}
${op ? `<div style="margin-bottom:2.5mm"><span class="sev h">OPPOSITION</span> ${n(op.posts)} attack posts from ${n(op.accounts)} accounts${arr(v.attackers)[0] ? `; ${esc(arr(v.attackers)[0].name)} led (${n(arr(v.attackers)[0].posts)} posts, ${n(arr(v.attackers)[0].engagement)} engagements)` : ''}.</div>` : ''}
${data?.news ? `<div><span class="sev l">MEDIA</span> ${n(data.news.anti)} critical headlines naming the Deputy CM: ${arr(data.news.critical_outlets).slice(0, 3).map((o) => `${esc(o.name)} (${n(o.anti)})`).join(', ')}.</div>` : ''}</div>
<div class="card" style="background:#fdf7ee;border-color:#ecd9b5"><h3>Offline: what the news shows</h3><div class="cs">Labour and recruitment disputes in statewide headlines this month</div>
<table class="bt"><thead><tr><th>Dispute</th><th class="r">Headlines</th><th class="r">Critical</th><th class="r">In the news</th></tr></thead><tbody>
${F.work.map((x) => `<tr><td><b>${esc(x.label)}</b></td><td class="r">${n(x.n)}</td><td class="r" style="color:${B3.red};font-weight:700">${n(x.critical)}</td><td class="r">${esc(rangeTxt(x.first, x.last))}</td></tr>`).join('')}</tbody></table>
${F.cal.length ? `<div style="margin-top:2.5mm"><b>Coming up:</b> ${andList(F.cal.map((x) => `${esc(x.label)} (${n(x.n)} headlines)`))}.</div>` : ''}
${data?.news?.sources ? `<div style="margin-top:2mm;font-size:8.6px;border-top:1px solid #ecd9b5;padding-top:1.6mm"><b>Main papers, from their RSS feeds:</b> ${arr(data.news.sources.papers).map((x) => `${esc(x.name)} ${n(x.naming)}${x.naming ? ` (${n(x.pro)} fav : ${n(x.anti)} crit)` : ''}`).join(', ')} headlines naming the Deputy CM this month.</div>` : ''}</div></div>
<div class="g" style="grid-template-columns:0.92fr 1.08fr;margin-top:2.5mm">
${GW ? `<div class="card"><h3>Goodwill Index</h3><div class="cs">0–100 · three measures, equal weight</div>
<div style="display:grid;grid-template-columns:36mm 1fr;gap:2mm;align-items:center"><div style="text-align:center">${gwGauge(GW.cur.index, GW.prev?.index, { w: 136 })}${GW.delta !== null ? `<div style="font-size:8.4px;font-weight:800;color:${GW.delta >= 0 ? B3.green : B3.red}">${GW.delta >= 0 ? '▲' : '▼'} ${Math.abs(GW.delta)} on last month</div>` : ''}</div>
<div><div style="font-size:8px;font-weight:700;color:${B3.grey}">3-month trend</div>${gwLine(GW.ps, { color: B3.navy, w: 220, h: 70 })}</div></div>
<div style="font-size:8.3px;line-height:1.45;margin-top:1mm"><div><b>${esc(gwBandNote(GW))}</b></div>
${GW.prev ? `<div><b>What moved it:</b> ${esc(gwMoved(GW))}.</div>` : ''}
<div><b>To raise it:</b>${g0 && g0.kind === 'demand' ? ` settle ${esc(inSent(g0))};` : ''}${SF.amp.length ? ' amplify the schemes on the right.' : ''} Share of voice (${pctTxt(GW.cur.base.sov)}) counts all posts naming the four leaders, and ${pctTxt(arr(v.voice_mix?.cur).find((x) => x.voice === 'Party / official')?.share)} of posts naming the Deputy CM are party or government; on ordinary people's posts only, it is ${pctTxt(GW.cur.sov_public)}.</div></div></div>` : ''}
${SF.rated.length ? `<div class="card"><h3>Scheme goodwill</h3><div class="cs">Public mood on all posts about each scheme (rated at 10+ public posts that took a side), against the Deputy CM's overall ${signed(SF.overall)}</div>
<table class="bt tight"><thead><tr><th>Scheme</th><th class="r">Mood</th><th class="r">For : against</th><th class="r">News</th><th>Call</th></tr></thead><tbody>
${SF.rated.map((x) => `<tr><td><b>${esc(shortScheme(x.name))}</b></td><td class="r"><b style="color:${x.call === 'FIX' ? B3.amber : B3.green}">${signed(x.net)}</b></td><td class="r">${n(x.pro)} : ${n(x.anti)}</td><td class="r" style="color:${B3.grey}">${x.news.n ? `${n(x.news.pro)} : ${n(x.news.anti)}` : '—'}</td><td><span class="sev ${x.call === 'AMPLIFY' ? 'g' : x.call === 'FIX' ? 'h' : 'l'}">${esc(x.call)}</span></td></tr>`).join('')}</tbody></table>
${SF.fix[0] ? `<div style="margin-top:1.5mm;font-size:8.4px"><b>${esc(shortScheme(SF.fix[0].name))}:</b> press ${n(SF.fix[0].news.pro)} of ${n(SF.fix[0].news.n)} favourable, but ${n(SF.fix[0].anti)} of ${n(SF.fix[0].sided)} public posts that took a side are critical${SF.fix[0].news.critical_latest ? `; latest critical headline: “${esc(clipT(SF.fix[0].news.critical_latest.title, 70))}”` : ''}.</div>` : ''}</div>` : ''}</div>
<div class="note" style="margin-top:2mm;font-size:7.6px"><b>About this data.</b> ${esc(period)} against the ${n(w.days)} days before; data up to ${esc(fmtIst(data?.data_as_of))}. <b>Next:</b> print editions of the five main papers, for rural and older readers.</div>
${footer(2)}</section>`;

    /* ── page 3: home ground and the state ── */
    const own = String(h?.constituency || '').toUpperCase();
    const acsBy = Object.fromEntries(arr(h?.acs).map((a) => [a.name, a]));
    const board = arr(v.districts?.board); const rank = h ? board.findIndex((x) => x.name === h.district) + 1 : 0;
    const homeNews = arr(h?.news?.latest);
    const happened = [...homeNews.filter((x) => x.side === 'anti').slice(0, 1), ...homeNews.filter((x) => x.side !== 'anti')].slice(0, 2);
    const dv = v.districts; const byD = Object.fromEntries(board.map((x) => [x.name, x]));
    const watchAll = board.filter((x) => x.sided >= 10 && x.net !== null && x.net < 30).sort((a, b) => a.net - b.net);
    const watch = watchAll.slice(0, 4);
    const labelSet = new Set(watch.map((x) => x.name).concat(h ? [h.district] : []));
    const allActs = planRows(data, F, todayIso, decisions);
    const acts = allActs.slice(0, 5).map((r) => [`${r.area}: ${r.action}`, r.owner, r.by, r.pri]);
    const pri = (p) => `<span class="sev ${p === 'DECIDE TODAY' ? 'c' : 'm'}">${esc(p)}</span>`;
    const p3 = `<section class="p">${top('03 · Ground', 'Home ground, the state, and the plan')}
<div class="eyebrow">Pithapuram, Kakinada and the districts</div>
<h1 class="hd">${h ? `${esc(h.district)} is secure.` : 'Home ground.'}<em>${watch.length ? `${watch.slice(0, 2).map((x) => esc(x.name)).join(' and ')} need a look.` : 'No district leans critical.'}</em></h1>
${h ? `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><h3>Home ground: ${esc(titleCase(h.constituency || ''))} and ${esc(h.district)} district</h3><span style="font-size:7.8px;color:${B3.grey}">${esc(h.mla ? `MLA ${h.mla}` : '')}${h.lok_sabha ? ` · ${esc(h.lok_sabha)} Lok Sabha` : ''}</span></div><div class="cs">Every monitored post located to the district, not only those naming the Deputy CM</div>
<div class="g" style="grid-template-columns:52mm 1fr 1fr;gap:4mm;align-items:start">
<div>${choro(h.map, arr(h.map?.acs).map((a) => ({ ...a, name: String(a.name).toUpperCase() })), (nm) => acsBy[nm]?.net ?? null, (nm) => titleCase(nm), { highlight: own })}
<div style="font-size:7.4px;color:${B3.grey};text-align:center">Seat outlined: ${esc(titleCase(own))} · colour = mood</div></div>
<div><div class="g" style="grid-template-columns:1fr 1fr;gap:2mm">
<div style="background:${B3.soft};padding:2mm 2.5mm;border-radius:2px"><div style="font-size:18px;font-weight:800;color:${B3.navy}">${n(h.n)}</div><div class="kl" style="color:${B3.grey}">all posts located to ${esc(h.district)}${rank ? ` (${rank}${rank === 1 ? 'st' : rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th'} of ${n(board.length)} districts)` : ''}</div></div>
<div style="background:${B3.soft};padding:2mm 2.5mm;border-radius:2px"><div style="font-size:18px;font-weight:800;color:${h.net >= 20 ? B3.green : B3.amber}">${signed(h.net)}</div><div class="kl" style="color:${B3.grey}">mood, all located posts (${n(h.pro)} : ${n(h.anti)}), was ${signed(h.prev_net)}</div></div></div>
<table class="bt" style="margin-top:2.5mm"><thead><tr><th>Seat</th><th class="r">Posts</th><th class="r">Mood</th></tr></thead><tbody>${arr(h.acs).map((a) => `<tr><td>${a.name === own ? `<b style="color:${B3.orange}">${esc(titleCase(a.name))} (Deputy CM)</b>` : esc(titleCase(a.name))}</td><td class="r">${n(a.n)}</td><td class="r">${a.net === null ? '<span style="color:#94a3b8">too few</span>' : `<b>${signed(a.net)}</b> <span style="color:${B3.grey}">(${n(a.pro)}:${n(a.anti)})</span>`}</td></tr>`).join('')}${h.n > arr(h.acs).reduce((a2, a) => a2 + a.n, 0) ? `<tr><td style="color:${B3.grey}">Not placed in a seat</td><td class="r" style="color:${B3.grey}">${n(h.n - arr(h.acs).reduce((a2, a) => a2 + a.n, 0))}</td><td></td></tr>` : ''}</tbody></table>
<div style="margin-top:2mm"><b>Talked about at home:</b> ${arr(h.topics).slice(0, 3).map((x) => `${esc(x.name)} (${n(x.n)})`).join(', ')}.</div></div>
<div><div style="font-size:9.8px;font-weight:800;color:${B3.navy}">In the news at home</div><div style="font-size:8.6px;color:${B3.grey};margin-bottom:1mm">${n(h.news?.n || 0)} headlines naming ${esc(titleCase(h.constituency || ''))}: ${n(h.news?.pro || 0)} favourable, ${n(h.news?.anti || 0)} critical</div>
${happened.map((x) => `<div style="border-top:1px solid ${B3.rule};padding:1.6mm 0"><div style="display:flex;justify-content:space-between;gap:4px;font-size:8.2px;color:${B3.grey}"><span>${esc(dm(x.date))} · ${esc(x.source || '')}</span>${x.side === 'anti' ? '<span class="sev c">COMPLAINT</span>' : x.side === 'pro' ? '<span class="sev g">POSITIVE</span>' : ''}</div><div style="font-size:9.2px;line-height:1.45">${esc(clipT(x.title, 95))}</div></div>`).join('')}</div></div></div>` : ''}
<div class="g" style="grid-template-columns:58mm 1fr;margin-top:3.5mm">
<div class="card"><h3>Mood by district</h3><div class="cs">Towards the government, all located posts</div><div style="height:43mm;display:flex;justify-content:center">${dv?.map ? choro(dv.map, arr(dv.map.districts), (nm) => (byD[nm] && byD[nm].sided >= 5 ? byD[nm].net : null), (nm) => (labelSet.has(nm) ? nm.split('-')[0] : null)) : ''}</div>
<div class="legend">${MOOD.map(([, c, l]) => `<span><i style="background:${c}"></i>${l.replace(' to ', '…')}</span>`).join('')}<span><i style="background:#e2e8f0"></i>under 5 took a side</span></div></div>
<div class="card"><h3>Areas to watch</h3><div class="cs">The worst ${n(watch.length)} of ${n(watchAll.length)} districts with 10+ public posts that took a side and mood below +30 · issue counts are critical posts</div>
<table class="bt"><thead><tr><th>District</th><th class="r">Mood</th><th class="r">Critical</th><th>Main issue</th><th>Most active critic</th></tr></thead><tbody>
${watch.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td class="r"><b style="color:${x.net < 0 ? B3.red : B3.amber}">${signed(x.net)}</b> <span style="color:${B3.grey};font-size:7.4px">${n(x.pro)}:${n(x.anti)}</span></td><td class="r">${n(x.critical)}</td><td>${x.issue ? `${esc(x.issue.name)} (${n(x.issue.n)})` : '—'}</td><td>${x.critic ? `${esc(x.critic.name)} (${n(x.critic.n)})` : '—'}</td></tr>`).join('')}</tbody></table>
${hot ? `<div class="note" style="margin-top:2.5mm">Among posts naming the Deputy CM, <b>${esc(hot.name)}</b> is the district flagged: ${n(hot.anti)} of ${n(hot.sided)} public posts critical, ${n(hot.top_account?.n || 0)} by ${esc(hot.top_account?.name || '')}.</div>` : ''}</div></div>
<h3 style="font-size:11px;font-weight:800;color:${B3.navy};margin:4mm 0 1mm">Action plan</h3>
<div style="background:#eef3fb;border-left:3px solid #2563eb;padding:1.6mm 3mm;margin-bottom:1.5mm;font-size:8.2px;line-height:1.45"><b style="color:#2563eb">How to read this plan.</b> ${esc(planNoteShort(data, F, todayIso))}</div>
<table class="bt"><thead><tr><th style="width:5mm">#</th><th>Action</th><th>Owner</th><th class="r">By</th><th>Priority</th></tr></thead><tbody>
${acts.map((a, i) => `<tr><td style="color:${B3.orange};font-weight:800">0${i + 1}</td><td>${esc(a[0])}</td><td style="color:#334155">${esc(a[1])}</td><td class="r"><b>${esc(a[2])}</b></td><td>${pri(a[3])}</td></tr>`).join('')}</tbody></table>
${allActs.length > acts.length ? `<div style="font-size:8px;color:${B3.grey};margin-top:1mm">The full plan in the Perception Brief has ${n(allActs.length)} actions in the same order; the rest: ${esc(allActs.slice(acts.length).map((r) => r.area.toLowerCase()).join(', '))}.</div>` : ''}

${footer(3)}</section>`;

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${esc(`Leader Perception Brief — ${name} — ${month}`)}</title><style>${BRIEF3_CSS}</style></head><body>${p1}${p2}${p3}</body></html>`;
};

/* ═════════════════════ POLITICIAN SENTIMENT REPORT ═════════════════════ */

export const buildPoliticianReportHtml = (data, opts = {}) => {
    const name = reportNameOf(data, opts);
    const title = `${name}: Politician Sentiment Report`;
    const s = data?.subject || {};
    const P = data?.politician || {};
    const w = data?.window || {};
    const t = data?.totals || {};
    const who = esc(s.name || data?.leader || '');

    const seat = [s.constituency ? `${s.constituency}${s.district ? ` (${s.district})` : ''}` : null].filter(Boolean).join('');
    const cover = sourceStrip(data)
        + hero('Politician Sentiment Report', [s.name || data?.leader,
            s.role && s.party ? `${s.role} (${s.party})` : (s.role || s.party), seat], data)
        + aboutBox(data, `naming ${who}`)
        + `<p class="org"><b>Peer set:</b> ${esc(arr(data?.peers).join(', ') || 'none with enough mentions this period')}.
Sentiment toward ${who} is compared with the previous period and with the peer average throughout.</p>`;

    /* 2. verdict */
    const posTop = arr(P.drivers?.positive)[0];
    const negTop = arr(P.drivers?.negative).find((d) => d.pct >= 30) || arr(P.drivers?.negative)[0];
    const topRisk = arr(data?.risks)[0];
    const lean = P.leaning ? String(P.leaning).toLowerCase() : null;
    const leanCls = lean === 'favourable' ? 'st-stable' : lean === 'unfavourable' ? 'st-critical' : 'st-rising';
    const verdict = P.leaning
        ? `<p class="para">Public sentiment on <b>${who}</b> this period is <b>${esc(lean)}</b>${P.direction ? ` and <b>${esc(P.direction)}</b>` : ''}
(net ${signed(t.public_net)}${t.prev_public_net !== null && t.prev_public_net !== undefined ? `, previous period ${signed(t.prev_public_net)}` : ''}).
${posTop ? `It is carried by <b>${esc(posTop.topic)}</b> (${pc(posTop.pct, posTop.count)} positive)` : 'No single theme carries the positive sentiment'}${negTop ? `; the main source of criticism is <b>${esc(negTop.topic)}</b> (${pc(negTop.pct, negTop.count)} negative)` : ''}.</p>
<div class="decide"><span class="k">Verdict</span><span><span class="status ${leanCls}">${esc(P.leaning)}${P.direction ? `, ${esc(P.direction)}` : ''}</span></span>
${topRisk ? `<span class="k">Biggest risk</span><span><b>${esc(topRisk.risk)}</b> — ${esc(topRisk.action)}</span>` : ''}</div>`
        : `<p class="para">Too few public posts about <b>${who}</b> took a side this period to give a reliable verdict (${n(t.public_sided)} did).</p>`;

    /* 3. scorecard */
    const better = (label) => (/Negative/.test(label) ? 'down' : /Neutral|Total|public/.test(label) ? 'none' : 'up');
    const fv = (r, v) => (v === null || v === undefined ? '—' : /Net/.test(r.label) ? signed(v) : r.unit === '%' ? pctTxt(v) : n(v));
    const sc = table(['Metric', 'This period', 'Previous', 'Change', 'Peer average'],
        arr(P.scorecard).map((r) => [esc(r.label),
            `<b>${r.unit === '%' && r.count && r.cur !== null && r.cur !== undefined ? pc(r.cur, r.count.n) : fv(r, r.cur)}</b>`,
            r.unit === '%' && r.prev_count && r.prev !== null && r.prev !== undefined ? pc(r.prev, r.prev_count.n) : fv(r, r.prev),
            changeCell(r, better(r.label)), fv(r, r.peer)]))
        + (arr(P.scorecard).some((r) => r.not_comparable) ? '<p class="small" style="margin-top:4px">n/c — collection volume differed between the two periods, so volume figures are not compared; ratios are.</p>' : '');

    /* 4. trend */
    const trig = table(['Date', 'Event / post that triggered it', 'Posts', 'Net sentiment shift'],
        arr(P.triggers).map((x) => [esc(fmtDay(x.day)), x.trigger ? `<b>${esc(x.trigger.account)}</b>: <span class="ex">${esc(x.trigger.text)}</span>` : '—',
            n(x.n), `<span style="color:${x.shift >= 0 ? COLOR.pos : COLOR.neg};font-weight:600">${signed(x.shift)} pts</span>`]));
    const trend = sentimentTrendSvg(data?.daily) + (trig ? `<h3>What moved it</h3>${trig}` : '');

    /* 5. drivers */
    const drv = (list, col) => table(['Issue / theme', 'Mentions', col, 'Example message'],
        arr(list).map((d) => [esc(d.topic), n(d.n), pc(d.pct, d.count), d.example ? `<span class="ex">${esc(d.example)}</span>` : '—']));
    const imap = table(['Issue', 'For', 'Neutral', 'Against', 'Net'],
        arr(P.issue_map).map((x) => [esc(x.topic), n(x.pro), n(x.neutral), n(x.anti),
            x.net === null ? '<span class="muted">—</span>' : `<span style="color:${x.net >= 20 ? COLOR.pos : x.net <= -20 ? COLOR.neg : COLOR.amber};font-weight:600">${signed(x.net)}</span>`]));
    const drivers = (drv(P.drivers?.positive, 'Positive %') ? `<h3>Positive drivers</h3>${drv(P.drivers?.positive, 'Positive %')}` : '')
        + (drv(P.drivers?.negative, 'Negative %') ? `<h3>Negative drivers</h3>${drv(P.drivers?.negative, 'Negative %')}` : '')
        + (imap ? `<h3>Issue-wise sentiment map</h3>${imap}` : '');

    /* 6. emotion */
    const emotions = arr(P.emotions).length
        ? table(['Emotion', 'Share', 'Dominant themes'], arr(P.emotions).map((e) => [esc(e.label), pc(e.share, e.n), esc(arr(e.themes).join(', ') || '—')]))
          + `<p class="small" style="margin-top:3px">Share of the ${n(P.emotion_base)} public posts that carry a clear emotion.</p>`
        : '';

    /* 7. who is speaking */
    const conc = data?.accounts?.concentration; const nv = data?.accounts?.new_voices;
    const voices = table(['Voice group', 'Share of mentions', 'Sentiment', 'Notable accounts'],
        arr(P.groups).map((g) => [esc(g.label), pc(g.share, g.n), g.sentiment === '—' ? '<span class="muted">—</span>' : toneChip(g.sentiment), esc(arr(g.accounts).join(', '))]))
        + ((conc || nv?.accounts) ? `<p style="margin-top:6px"><b>Concentration check:</b> ${conc ? `the five most active public accounts produce ${pc(conc.top5_share, conc.top5_posts)} of public mentions` : ''}${conc && nv?.accounts ? '; ' : ''}${nv?.accounts ? `${n(nv.accounts)} public accounts appeared for the first time this period (${pc(nv.share, nv.posts)} of public posts)` : ''}.</p>` : '');

    /* 8. geography, platform, language */
    const netCell = (v) => (v === null || v === undefined ? '<span class="muted">—</span>'
        : `<span style="color:${v >= 20 ? COLOR.pos : v <= -20 ? COLOR.neg : COLOR.amber};font-weight:600">${signed(v)}</span>`);
    const geo = data?.geography || {};
    const dist = table(['District', 'Mentions', 'Net'], arr(geo.districts).slice(0, 6).map((d) => [esc(d.name), n(d.n), netCell(d.net)]));
    const plat = table(['Platform', 'Share', 'Net'], arr(data?.platforms).map((p) => [esc(p.name), pc(p.share, p.n), netCell(p.net)]));
    const lang = table(['Language', 'Share', 'Net'], arr(data?.languages).map((l) => [esc(l.name), pc(l.share, l.n), netCell(l.net)]));
    const geoBody = (dist || plat || lang) ? `<div class="grid3">
<div>${dist ? `<h3>By district</h3>${dist}<p class="small">District identified for ${pc(geo.tagged_pct, geo.tagged_n)} of ${n(geo.total)} posts.</p>` : ''}</div>
<div>${plat ? `<h3>By platform</h3>${plat}` : ''}</div>
<div>${lang ? `<h3>By language</h3>${lang}` : ''}</div></div>` : '';

    /* 9. peer benchmark */
    const bench = arr(P.benchmark);
    const peerTable = bench.length > 1 ? table(['Leader', 'Mentions', 'Share of voice', 'Net sentiment', 'Top positive theme', 'Top negative theme'],
        bench.map((b, i) => [i === 0 ? `<b>${esc(b.name)}</b>` : esc(b.name), n(b.mentions), pc(b.sov, b.mentions), netCell(b.net),
            esc(b.top_positive || '—'), esc(b.top_negative || '—')])) : '';
    const peerSo = (() => {
        if (bench.length < 2) return null;
        const me = bench[0]; const others = bench.slice(1);
        const bestNet = others.filter((o) => o.net !== null).sort((a, b) => b.net - a.net)[0];
        const sovLead = others.every((o) => (o.sov || 0) < (me.sov || 0));
        const out = [`<b>${who}</b> ${sovLead ? 'leads' : 'trails'} the peer set on share of voice (${pc(me.sov, me.mentions)} mentions).`];
        if (me.net !== null && bestNet) {
            out.push(me.net > bestNet.net
                ? `Net sentiment is also the strongest (${signed(me.net)}; next best ${esc(bestNet.name)} at ${signed(bestNet.net)}).`
                : `${esc(bestNet.name)} has the strongest net sentiment (${signed(bestNet.net)} against ${signed(me.net)}).`);
        }
        if (me.top_negative) out.push(`The theme to work on is ${esc(me.top_negative)}.`);
        return out.join(' ');
    })();

    /* 10. top posts */
    const tops = table(['Rank', 'Post', 'Platform', 'Engagement', 'Sentiment'],
        arr(P.top_posts).map((x) => [`<b>${esc(x.rank)}</b>`,
            `<b>${esc(x.post.account)}</b>${x.post.handle ? ` <span class="small">${esc(x.post.handle)}</span>` : ''} · <span class="small">${esc(fmtDate(x.post.date))}</span><br/><span class="ex">${esc(x.post.text)}</span>`,
            esc(x.post.platform), n(x.post.engagement),
            toneChip(x.post.side === 'pro' ? 'Positive' : x.post.side === 'anti' ? 'Negative' : 'Neutral')]));

    /* 11. risks and opportunities */
    const ro = table(['Type', 'Item', 'Severity / potential', 'Evidence', 'Recommended response'], [
        ...arr(data?.risks).slice(0, 4).map((r) => ['Risk', esc(r.risk), sevChip(r.severity), `<span class="small">${esc(r.evidence)}</span>`, esc(r.action)]),
        ...arr(data?.opportunities).map((o) => ['Opportunity', esc(o.item), sevChip(o.pro >= 25 ? 'High' : 'Medium'), `<span class="small">${esc(o.evidence)}</span>`, esc(o.response)]),
    ]);

    /* 12. recommendations */
    const posD = arr(P.drivers?.positive).filter((d) => d.pct >= 60).slice(0, 2);
    const negD = arr(P.drivers?.negative).filter((d) => d.pct >= 30).slice(0, 2);
    const weakPlat = arr(data?.platforms).filter((p) => p.net !== null).sort((a, b) => a.net - b.net)[0];
    const weakDist = arr(geo.districts).filter((d) => d.net !== null).sort((a, b) => a.net - b.net)[0];
    const weakLang = arr(data?.languages).filter((l) => l.net !== null).sort((a, b) => a.net - b.net)[0];
    const rising = arr(data?.topics).filter((x) => x.growth !== null && x.growth >= 25 && x.n >= 15)[0];
    const recs = [
        posD.length || arr(data?.opportunities).length ? `<li><b>Amplify:</b> ${[
            ...posD.map((d) => `${esc(d.topic)} (${pc(d.pct, d.count)} positive)`),
            ...arr(data?.opportunities).map((o) => `${esc(o.topic)} (strong public support, little official amplification)`)].join('; ')} — keep on-ground results in front of the public.</li>` : '',
        negD.length ? `<li><b>Counter:</b> ${negD.map((d) => `${esc(d.topic)} (${pc(d.pct, d.count)} negative)`).join('; ')} — answer with facts and figures${weakPlat ? `, starting on ${esc(weakPlat.name)}, where ${weakPlat.net >= 20 ? 'support is lowest' : 'sentiment is weakest'} (net ${signed(weakPlat.net)})` : ''}.</li>` : '',
        (weakDist || weakLang) ? `<li><b>Engage:</b> ${[
            weakDist ? `${esc(weakDist.name)} district (net ${signed(weakDist.net)})` : null,
            weakLang ? `${esc(weakLang.name)} conversations (net ${signed(weakLang.net)})` : null].filter(Boolean).join(' and ')} are the ${
            [weakDist, weakLang].filter(Boolean).every((x) => x.net >= 20) ? 'least supportive' : 'weakest'} segments.</li>` : '',
        (rising || nv?.share >= 20) ? `<li><b>Watch:</b> ${[
            rising ? `${esc(rising.topic)} (share of conversation ${pc(rising.share_prev, rising.prev)} → ${pc(rising.share_now, rising.n)})` : null,
            nv?.share >= 20 ? `${n(nv.accounts)} accounts new to the conversation` : null].filter(Boolean).join('; ')}.</li>` : '',
    ].filter(Boolean).join('');

    const body = cover
        + section('', 'Sentiment verdict', verdict + howToRead({ scorecard: P.scorecard }))
        + headline(data)
        + numbered([
            ['Sentiment scorecard', sc],
            ['Sentiment trend', trend],
            ['What is driving sentiment', drivers],
            ['Emotion and tone', emotions],
            ['Who is speaking', voices],
            ['Geography, platform and language', geoBody],
            ['Peer benchmark', peerTable + sowhat(peerSo)],
            ['Top posts and moments', tops],
            ['Reputation risks and opportunities', ro],
            ['Recommendations', recs ? `<ul class="tight">${recs}</ul>` : ''],
        ]);
    return page(`${title} — ${s.name || ''} — ${fmtDate(w.to)}`, body);
};

/**
 * Running header and footer for the PDF renderer (POST /brief/pdf `chrome`),
 * as in the company brief template: report name and part on the left,
 * classification and report id on the right; who prepared it and the page
 * number below.
 */
export const reportChrome = (data, kind, opts = {}) => {
    const name = reportNameOf(data, opts);
    const label = kind === 'politician' ? 'Politician Sentiment Report' : 'Executive Brief';
    return {
        headerLeft: `${name} · ${label}${data?.leader ? ` · ${data.leader}` : ''}`,
        headerRight: `Confidential · ${reportIdOf(data, kind === 'politician' ? 'PSR' : 'EB')}`,
        footerLeft: `Prepared by JSP Political Watch · generated ${fmtIst(data?.generated_at)}`,
    };
};
