/**
 * companyBriefTemplate — JSP Political Watch's executive-brief layout (the
 * watermark template of the client briefs, e.g. the Chromebook peer
 * benchmark): source strip, big title with the company mark, "about" box,
 * blue-bar section headings, indicator cards, tinted tables, coloured
 * key-findings bars, the tiled mark as a watermark, and a running header and
 * footer (drawn by the PDF renderer from `chrome`, see briefPdfController).
 *
 * Used for internal / client briefs that carry the company's own branding.
 * The application itself stays JSP Political Watch-branded; nothing here touches it.
 *
 * Static HTML only (the renderer runs with JavaScript off): every image is a
 * data: URI, every chart is CSS.
 *
 * buildCompanyBriefHtml({ title, pages: [{ part, kicker, heading, sub, source, blocks: [...] }] })
 * Blocks: { type: 'hero' | 'about' | 'organised' | 'heading' | 'para' | 'note' | 'cards' | 'table' | 'findings' | 'bars' | 'kv' }
 */
import { BCSS_MARK, BCSS_WATERMARK } from './bcssLogo';

const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** **bold** inside an escaped string. */
const rich = (v) => esc(v).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

const BLUE = '#2563eb';
const NAVY = '#111827';
const FINDING_COLOURS = ['#1d4ed8', '#dc2626', '#ea580c', '#16a34a', '#15803d', '#7c3aed'];

const block = (b) => {
    switch (b.type) {
    case 'hero':
        return `<div class="hero">
          <div class="hl"><h1>${esc(b.title)}</h1><div class="hsub">${b.subtitle.map((s) => `<span>${esc(s)}</span>`).join('<i>|</i>')}</div></div>
          <div class="hp"><div class="cap">${esc(b.periodLabel || 'Reporting period')}</div><div class="per">${esc(b.period)}</div>${b.periodNote ? `<div class="pn">${esc(b.periodNote)}</div>` : ''}</div>
          <div class="brand"><img src="${BCSS_MARK}" alt=""><div class="bn">JSP Political Watch</div></div>
        </div>`;
    case 'about':
        return `<div class="about"><b>${esc(b.lead)}</b> ${rich(b.text)}</div>`;
    case 'organised':
        return `<p class="org"><b>How this report is organised:</b> ${esc(b.text)}</p>`;
    case 'heading':
        return `<h2><span>${esc(b.text)}</span>${b.note ? `<em>${esc(b.note)}</em>` : ''}</h2>`;
    case 'para':
        return `<p class="para">${rich(b.text)}</p>`;
    case 'note':
        return `<div class="about"><b>${esc(b.lead)}</b> ${rich(b.text)}</div>`;
    case 'cards':
        return `<div class="cards c${b.items.length}">${b.items.map((c) => `<div class="card"><div class="cl">${esc(c.label)}</div>
          <div class="cv${String(c.value).length > 9 ? ' sm' : ''}">${esc(c.value)}</div>
          ${c.red ? `<div class="cr">${esc(c.red)}</div>` : ''}${c.grey ? `<div class="cg">${esc(c.grey)}</div>` : ''}</div>`).join('')}</div>`;
    case 'table': {
        const cols = b.cols;
        return `<table class="tbl"><colgroup>${cols.map((c) => `<col style="width:${c.w}%">`).join('')}</colgroup>
          <thead><tr>${cols.map((c) => `<th${c.r ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
          <tbody>${b.rows.map((row) => `<tr>${row.map((cell, i) => `<td${cols[i]?.r ? ' class="r"' : ''}>${cell && cell.html ? cell.html : rich(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>
          ${b.foot ? `<p class="foot">${rich(b.foot)}</p>` : ''}`;
    }
    case 'findings':
        return `<div class="finds">${b.items.map((f, i) => `<div class="find" style="border-left-color:${FINDING_COLOURS[i % FINDING_COLOURS.length]}">
          <div class="ft">${i + 1} · ${esc(f.title)}</div><div class="fx">${rich(f.text)}</div></div>`).join('')}</div>`;
    case 'bars': {
        const max = Math.max(1, ...b.items.map((x) => Number(x.value) || 0));
        return `<div class="bars">${b.items.map((x) => `<div class="bar"><div class="bl">${esc(x.label)}</div>
          <div class="bt"><i style="width:${Math.max(2, ((Number(x.value) || 0) / max) * 100)}%;background:${x.color || '#d9482b'}"></i></div>
          <div class="bv">${esc(x.text ?? x.value)}</div></div>`).join('')}</div>`;
    }
    case 'kv':
        return `<table class="tbl kv"><colgroup><col style="width:30%"><col style="width:70%"></colgroup>
          <thead><tr><th>${esc(b.head?.[0] || 'Parameter')}</th><th>${esc(b.head?.[1] || 'Detail')}</th></tr></thead>
          <tbody>${b.rows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${rich(v)}</td></tr>`).join('')}</tbody></table>`;
    default:
        return '';
    }
};

export const buildCompanyBriefHtml = (doc) => {
    const pages = (doc.pages || []).map((p) => `<section class="page">
      ${p.source ? `<div class="src"><b>Source:</b> ${esc(p.source)}</div>` : ''}
      ${p.kicker ? `<div class="kick">${esc(p.kicker)}</div>${p.kickerSub ? `<div class="ksub">${esc(p.kickerSub)}</div>` : ''}` : ''}
      ${p.heading ? `<div class="ph">${esc(p.heading)}</div>${p.sub ? `<div class="psub">${esc(p.sub)}</div>` : ''}` : ''}
      ${(p.blocks || []).map(block).join('\n')}
    </section>`).join('\n');

    const css = `
    @page { size: A4; margin: 17mm 13mm 15mm 13mm; }
    * { box-sizing: border-box; }
    html { margin: 0; padding: 0; background: #fff; }
    body { margin: 0; padding: 0; background: transparent; }   /* transparent so the watermark behind shows */
    body { font-family: 'Inter', 'Noto Sans Telugu', 'Noto Sans Devanagari', Arial, sans-serif; color: #1f2937; font-size: 10px; line-height: 1.45; }
    /* Pre-faded tile (no opacity/filter): stays a light repeated image, crisp in print. */
    .wm { position: fixed; inset: -20mm; z-index: -1;
      background-image: url("${BCSS_WATERMARK}"); background-size: 48px 45px; background-repeat: repeat; }
    .page { page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    .src { background: #eef3fb; border-left: 3px solid ${BLUE}; padding: 6px 10px; font-size: 9.5px; color: #374151; margin-bottom: 12px; }
    .hero { display: grid; grid-template-columns: 1fr auto auto; gap: 16px; align-items: start; margin: 4px 0 10px; }
    .hero h1 { font-size: 34px; line-height: 1.05; font-weight: 800; color: ${NAVY}; margin: 0 0 6px; letter-spacing: -.5px; }
    .hsub { font-size: 17px; color: ${BLUE}; } .hsub i { color: #94a3b8; font-style: normal; margin: 0 8px; }
    .hp { text-align: right; padding-top: 4px; } .cap { font-size: 9px; letter-spacing: .6px; text-transform: uppercase; color: #6b7280; }
    .per { font-size: 17px; font-weight: 800; color: ${NAVY}; margin: 2px 0; } .pn { font-size: 9px; color: #6b7280; }
    .brand { text-align: center; } .brand img { height: 42px; display: block; margin: 0 auto 2px; }
    .bn { font-weight: 800; font-size: 11px; color: ${NAVY}; white-space: nowrap; } .bt { font-size: 8.5px; color: ${BLUE}; } .bt span { color: #ea580c; }
    .about { background: #e9f0fb; border-left: 3px solid ${BLUE}; padding: 9px 12px; margin: 8px 0 10px; font-size: 10px; }
    .about > b:first-child { color: ${BLUE}; }
    .org { font-size: 9.5px; color: #4b5563; margin: 0 0 8px; }
    h2 { display: flex; justify-content: space-between; align-items: baseline; margin: 14px 0 7px; font-size: 14.5px; font-weight: 800; color: ${NAVY}; page-break-after: avoid; }
    h2 span { border-left: 4px solid ${BLUE}; padding-left: 8px; } h2 em { font-style: normal; font-weight: 400; font-size: 9.5px; color: #6b7280; }
    .para { margin: 0 0 6px; font-size: 10.2px; }
    .kick { font-size: 16px; font-weight: 800; color: ${BLUE}; margin-top: 4px; } .ksub { font-size: 9.5px; color: #6b7280; margin-bottom: 4px; }
    .ph { font-size: 30px; font-weight: 800; color: ${NAVY}; letter-spacing: -.4px; line-height: 1.1; margin-top: 4px; } .psub { font-size: 10px; color: #6b7280; margin-bottom: 4px; }
    .cards { display: grid; gap: 0; border: 1px solid #dbe3ef; margin-bottom: 8px; page-break-inside: avoid; }
    .cards.c3 { grid-template-columns: repeat(3, 1fr); } .cards.c4 { grid-template-columns: repeat(4, 1fr); } .cards.c2 { grid-template-columns: repeat(2, 1fr); }
    .card { padding: 7px 12px; border-right: 1px solid #dbe3ef; } .card:last-child { border-right: 0; }
    .cl { font-size: 10px; color: #374151; } .cv { font-size: 26px; font-weight: 800; color: ${NAVY}; line-height: 1.15; margin: 3px 0 2px; } .cv.sm { font-size: 19px; margin: 8px 0 6px; }
    .cr { font-size: 9.5px; color: #dc2626; font-weight: 600; } .cg { font-size: 9px; color: #6b7280; }
    .tbl { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 4px; page-break-inside: auto; }
    .tbl th { background: #e8eef8; text-align: left; font-size: 9.2px; font-weight: 700; color: #374151; padding: 5px 8px; vertical-align: bottom; }
    .tbl td { padding: 5px 8px; border-bottom: 1px solid #e5e7eb; font-size: 9.6px; vertical-align: top; overflow-wrap: anywhere; }
    .tbl tr { page-break-inside: avoid; } .tbl .r { text-align: right; }
    .tbl a { color: ${BLUE}; text-decoration: none; }
    .foot { font-size: 8.8px; color: #6b7280; margin: 2px 0 6px; }
    .finds { margin-top: 2px; } .find { border-left: 4px solid; padding: 3px 0 3px 10px; margin-bottom: 7px; page-break-inside: avoid; }
    .ft { font-weight: 800; color: ${NAVY}; font-size: 10.5px; } .fx { font-size: 10px; }
    .bars { margin: 4px 0 8px; } .bar { display: grid; grid-template-columns: 34% 1fr 46px; align-items: center; gap: 8px; margin: 2px 0; font-size: 9.6px; }
    .bt { height: 11px; background: #e8eef8; border-radius: 2px; overflow: hidden; } .bt i { display: block; height: 100%; }
    .bv { text-align: right; font-weight: 700; }
    `;
    const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Noto+Sans+Telugu:wght@400;700&family=Noto+Sans+Devanagari:wght@400;700&display=swap" rel="stylesheet">`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.title || 'Brief')}</title>${fonts}<style>${css}</style></head>
    <body><div class="wm"></div>${pages}</body></html>`;
};
