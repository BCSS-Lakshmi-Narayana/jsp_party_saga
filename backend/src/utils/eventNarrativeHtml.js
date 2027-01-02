/**
 * eventNarrativeHtml — the Narrative Brief of one event as portrait A4 pages, from the data of
 * services/eventNarrativeService.js. Same template as the party-wide Narrative Brief: navy and
 * orange, positive (P) and negative (N) cards, each with its evidence, a message and what to avoid.
 *
 * The PDF renderer runs without JavaScript, so everything here is static HTML and SVG.
 */
const fs = require('fs');
const path = require('path');
const { APP_NAME } = require('../config/deployment');

const OR = '#f16a20'; const NV = '#0e2646'; const GR = '#1f9d6b'; const GT = '#167a52'; const RD = '#d64545'; const SL = '#64748b';
const VOICES = [['media', 'Media', '#16335e'], ['public', 'Public', OR], ['jsp', 'Jana Sena', '#5b8def'], ['gov', 'Govt', '#9fb0c8'], ['opp', 'YSRCP', RD]];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

const ICONS = {
    train: '<rect x="5" y="3" width="14" height="14" rx="2"/><path d="M5 11h14M8.5 14h.01M15.5 14h.01M8 17l-2 4M16 17l2 4"/>',
    woman: '<circle cx="12" cy="8" r="5"/><path d="M12 13v8M9 18h6"/>',
    dome: '<path d="M3 21h18M6 21v-8M18 21v-8M5 13h14M6 13a6 6 0 0 1 12 0M12 7V3M10.5 21v-4a1.5 1.5 0 0 1 3 0v4"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4"/>',
    clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M8 12h8M8 16h5"/>',
    up: '<path d="M22 7l-8.5 8.5-5-5L2 17M16 7h6v6"/>',
    plus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M19 8v6M22 11h-6"/><circle cx="9" cy="7" r="4"/>',
    star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
    swap: '<path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>',
    sprout: '<path d="M7 20h10M12 20v-9M12 11C12 7 9 5 4 5c0 4 3 6 8 6zM12 13c0-3 2.5-6 8-6 0 4-3 6-8 6z"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"/>',
    bridge: '<path d="M2 17h20M6 21V6M18 21V6M6 7c2.5 6 9.500 6 12 0M2 12l4-5M22 12l-4-5"/>',
    msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h6M7 12h10M7 16h10"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    horn: '<path d="M3 11l18-6v14L3 13zM11.600 16.800a3 3 0 1 1-5.800-1.600"/>',
    bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.700c.6.5 1 1.300 1 2.300h6c0-1 .4-1.800 1-2.300A7 7 0 0 0 12 2z"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="M4.93 4.93l14.14 14.14"/>',
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Straight quotes and apostrophes from the posts become typographic ones. */
const say = (s) => esc(String(s ?? '').replace(/\bRs\.? ?(?=\d)/g, '₹').replace(/(\w)'(\w|\s|$|[.,;:])/g, '$1’$2').replace(/(^|[\s(])'/g, '$1‘').replace(/'/g, '’').replace(/(^|[\s(])"/g, '$1“').replace(/"/g, '”'));
const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const kilo = (n) => (n < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1)}K` : `${Math.round(n / 1000)}K`);
const dm = (d) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const dmy = (d) => `${dm(d)} ${d.slice(0, 4)}`;
const longMonth = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dLong = (d, year = true) => `${Number(d.slice(8, 10))} ${longMonth[Number(d.slice(5, 7)) - 1]}${year ? ` ${d.slice(0, 4)}` : ''}`;
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const span2 = (a, b) => (b - a === 1 ? `${a} and ${b}` : `${a} to ${b}`);
const joinList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const ico = (k) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k] || ICONS.info}</svg>`;

const images = {};
const image = (file) => {
    if (!(file in images)) {
        try { images[file] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '../../assets/brand', file)).toString('base64')}`; }
        catch (err) { console.warn(`[narrativeBrief] ${file} not loaded: ${err.message}`); images[file] = ''; }
    }
    return images[file];
};
const img = (file) => (image(file) ? `<img src="${image(file)}" alt="">` : '');

const CSS = `@page{size:A4;margin:0}*{box-sizing:border-box}
body{margin:0;font:400 7.6pt/1.42 Inter,'Noto Sans Telugu','Noto Sans Devanagari',Arial,sans-serif;color:#334155;-webkit-print-color-adjust:exact;print-color-adjust:exact}
section{width:210mm;height:296.9mm;padding:10mm 13mm 16mm;position:relative;page-break-after:always;overflow:hidden}section:last-child{page-break-after:auto}
footer{position:absolute;left:13mm;right:13mm;bottom:7mm;border-top:1px solid #d9dee7;padding-top:2mm;display:flex;justify-content:space-between;align-items:center;font-size:6.2pt;color:#64748b}footer b{background:${NV};color:#fff;padding:.7mm 2mm;border-radius:2px}
.ic{width:3.1mm;height:3.1mm;flex:none;display:block}
.top{display:flex;justify-content:space-between;align-items:center;font-size:6.2pt;letter-spacing:.14em;color:#64748b;margin-bottom:3mm}.top b{color:${OR};margin-right:1mm}.top img{height:10.4mm;width:auto;margin:-2.9mm 0 -2.3mm;display:block}
.hero{margin:-10mm -13mm 5mm;padding:7.5mm 13mm 6.5mm;background:radial-gradient(120% 150% at 88% 8%,#1d4f91 0,#143362 42%,#0b1f3f 100%);color:#fff}
.hr,.lg{display:flex;align-items:center}.hr{justify-content:space-between}.lg{gap:2.4mm;font-size:7pt;line-height:1.3}.lg>img{width:9mm;height:9mm;border-radius:50%;object-fit:cover;background:#fff}
.cf{text-align:right;font-size:6.2pt;letter-spacing:.2em;color:#b9c7dd;line-height:1.7}.cf b{color:${OR}}.chip{background:#fff;border-radius:1.6mm;padding:1.4mm 2.4mm;margin:-2.9mm 0 -2.9mm 2mm;display:flex}.chip img{height:14mm;width:auto}
.otag{display:inline-block;background:${OR};font-weight:700;font-size:6.8pt;padding:1.6mm 3mm;margin:4.5mm 0 2.4mm;letter-spacing:.02em}
h1{font-size:21pt;font-weight:800;letter-spacing:-.025em;margin:0;line-height:1.15}h1 em,h2 em{color:${OR};font-style:normal}.sub{margin:1.6mm 0 3.6mm;color:#cdd8e8;font-size:7.4pt}
.kpi{display:flex;border:1px solid #47648f}.kpi>div{flex:1;padding:2.8mm 3.2mm;border-left:1px solid #47648f}.kpi>div:first-child{border:0}.kpi b{display:block;font-size:17pt;font-weight:800;line-height:1.15;letter-spacing:-.02em}.kpi span{display:block;font-size:7.1pt;line-height:1.35}.kpi small{display:block;font-size:6.5pt;color:#a9bad3;margin-top:.8mm;line-height:1.4}
.tag{font-size:6.2pt;font-weight:700;letter-spacing:.16em;color:${NV};display:flex;align-items:center;gap:2mm}.tag:before{content:"";width:4.2mm;height:.8mm;background:${OR}}
h2{font-size:18.5pt;font-weight:800;letter-spacing:-.025em;line-height:1.13;color:${NV};margin:.8mm 0 3mm}h3{font-size:9pt;font-weight:700;color:${NV};margin:0}h4{font-size:8.6pt;font-weight:700;color:${NV};margin:0 0 1.6mm}
small{font-size:6.5pt;color:#64748b;line-height:1.35}.row{display:flex;gap:3.5mm;align-items:stretch}.row>*{flex:1;min-width:0}.row+.row{margin-top:2mm}
.card{border:1px solid #d9dee7;border-radius:2px;padding:2.4mm 3.8mm;background:#fff}.card>small{display:block;margin:.6mm 0 1.6mm}.cream{background:#fdf6ea;border-color:#ecd9b4}
table{border-collapse:collapse;width:100%}th{font-size:5.9pt;letter-spacing:.08em;text-transform:uppercase;color:#64748b;text-align:left;font-weight:600;border-bottom:1.2px solid ${NV};padding:1mm 1.6mm 1mm 0;vertical-align:bottom}td{border-bottom:1px solid #e3e8ef;padding:.95mm 1.6mm .95mm 0;vertical-align:middle;font-size:7.1pt;line-height:1.36;color:#1e293b}tr:last-child td{border-bottom:0}.airy td{padding-top:1.35mm;padding-bottom:1.35mm}.n{text-align:right;font-variant-numeric:tabular-nums;padding-right:2.4mm}
.bar{display:flex;gap:.4mm;height:2.3mm;width:26mm}.bar i{display:block;border-radius:1px}.lgd{display:flex;gap:3mm;font-size:6.4pt;color:#475569;margin-top:1mm}.lgd i{display:inline-block;width:2.2mm;height:2.2mm;border-radius:1px;margin-right:1mm;vertical-align:-.2mm}
.pg{padding:2.6mm 3.6mm 1.6mm;margin-bottom:4mm}.ph{display:flex;align-items:baseline;gap:3mm;margin-bottom:1mm}.g2{display:grid;grid-template-columns:1fr 1fr;grid-auto-flow:column;column-gap:6mm}
.pi{display:flex;align-items:center;gap:1.7mm;border-top:1px solid #e3e8ef;padding:2.8mm 0}.pi>i{font-style:normal;font-weight:800;font-size:7.6pt;color:#fff;background:${GR};border-radius:1mm;width:7.2mm;text-align:center;padding:1.1mm 0;flex:none}.ng .pi>i{background:${RD}}.ng .pi{padding:2.4mm 0}
.pt{flex:1;min-width:0}.pt b{display:block;color:${NV};font-size:7.8pt;letter-spacing:-.01em;line-height:1.3}.pt span{display:block;color:#475569;font-size:6.7pt;line-height:1.35}.ng .pt span{color:#0f5c3c}
.pn{text-align:right;flex:none;width:8.4mm}.pn b{display:block;font-size:12.5pt;font-weight:800;line-height:1.05;color:${GT}}.ng .pn b{color:#c23a3a;font-size:11pt}.pn.e{width:11.6mm}.pn.e b{color:${NV}}.pn span{font-size:5.7pt;color:#64748b}
.b3>div{border-top:1.6px solid ${OR};padding-top:1.4mm}.b3 h4{margin:0 0 .5mm}.b3 p{margin:0;font-size:7.1pt;line-height:1.4}
.bc{min-height:54mm;display:flex;border:1px solid #cfd7e3;border-radius:1.2mm;overflow:hidden;margin-bottom:2.2mm;break-inside:avoid}.mix .bc{min-height:50mm}.few .bc{min-height:64mm}
.bl{width:22.5mm;flex:none;background:${NV};color:#fff;padding:2.6mm}.tp{display:flex;align-items:center;justify-content:space-between;margin-bottom:3.4mm}.tp i{font-style:normal;font-weight:800;font-size:8pt;background:${GR};border-radius:.8mm;padding:.9mm 1.8mm}.tp .ic{width:6.4mm;height:6.4mm;color:#7fd8b4}.neg .tp i{background:${RD}}.neg .tp .ic{color:#ff9a90}
.bl b{display:block;font-size:20pt;font-weight:800;line-height:1}.bl b.s{font-size:14pt;margin-top:3mm}.bl span{font-size:6.6pt;color:#b9c7dd}
.br{flex:1;min-width:0;display:flex;flex-direction:column;padding:1.4mm 2.4mm 1.6mm}.bt{display:flex;align-items:baseline;justify-content:space-between;gap:3mm;margin-bottom:1.1mm}.bt h3{font-size:10.8pt;white-space:nowrap}.bt span{font-size:6.8pt;color:#64748b;text-align:right}.bt span b{color:${NV}}
.bx{border:1px solid #dbe2eb;border-radius:.8mm;background:#fff}.b1{display:flex;gap:1.4mm}.st{background:#f5f7fa;display:flex;align-items:center;justify-content:center;gap:1.2mm;padding:0 1.6mm;flex:none;min-width:18mm}.st b{font-size:10.5pt;font-weight:800;line-height:1.1;color:${NV}}.st span{font-size:6.1pt;color:#64748b}.st .ic{color:#64748b}
.wh{background:#f5f7fa;padding:.7mm 2.2mm;font-size:6.2pt;color:#475569;flex:1;min-width:0}.wt{display:flex;justify-content:space-between;align-items:center;gap:2.4mm;line-height:1.5}.wt b{color:${NV};white-space:nowrap}.wt em{font-style:normal;color:#64748b;white-space:nowrap}.v5{padding:.7mm 1.6mm}.v5 .who{gap:1.1mm}.v5 .wt{gap:1mm;font-size:5.6pt}.wt .ic{color:${NV};width:2.8mm;height:2.8mm;margin-right:-1.4mm}.vl{display:flex;height:2mm;gap:.3mm;flex:1}.vl i{display:block}.who{display:flex;gap:2mm;white-space:nowrap}.who i{display:inline-block;width:1.8mm;height:1.8mm;border-radius:.4mm;margin-right:.8mm;vertical-align:-.1mm}
.b2{display:grid;grid-template-columns:.95fr 1.6fr 1.05fr;gap:1.4mm;flex:1;margin-top:1.3mm}.neg .b2{grid-template-columns:.88fr 1.42fr 1.26fr}.b2 .bx{overflow:hidden;display:flex;flex-direction:column;min-width:0}
.sh{display:flex;align-items:center;gap:1.3mm;background:#e9eef5;color:#16335e;padding:.8mm 1.9mm;font-size:6.9pt}.sh b{flex:1}.sh em{font-style:normal;font-size:5.9pt;color:#64748b}.sb{padding:.9mm 1.8mm 1mm}.br p{font-size:7.1pt;line-height:1.33;margin:0;color:#1e293b}
.gb{background:#eef8f3;border-color:#bfe3d1}.gb .sh{background:#d5efe2;color:#0f5c3c}.br .ms{font-size:8.1pt;font-weight:700;color:#0f5c3c;line-height:1.25;margin-bottom:.4mm}.av{margin-top:auto;background:#fff8f7;border-top:1px solid #f3d3d0}.gb .av .sh{background:#fbe3e1;color:#a32c2c}.gb a,td a{color:#1d4a8a;text-decoration:none}
.ex{margin:0;padding:0;list-style:none;font-size:6.8pt;line-height:1.33}.ex li{display:flex;gap:2.4mm;margin-bottom:.4mm;padding-left:2.6mm;position:relative}.ex li:before{content:"";position:absolute;left:0;top:1.15mm;width:1.1mm;height:1.1mm;background:${OR}}.ex a{color:#1d4a8a;text-decoration:none}.ex li span{flex:1;min-width:0;overflow-wrap:anywhere}.ex li em{font-style:normal;font-weight:600;color:${NV}}
.tls{display:flex;gap:2mm}.tl{flex:1;border:1px solid #d9dee7;border-top:2px solid ${OR};border-radius:2px;padding:1.8mm 2.4mm}.tl b{display:block;font-size:11.5pt;font-weight:800;color:${NV};line-height:1.2}.tl span{display:block;font-size:6.7pt;line-height:1.35}.tl a{display:block;font-size:6pt;color:#1d4a8a;text-decoration:none;margin-top:.6mm}
.vd{margin:0 0 4mm;font-size:9.4pt;line-height:1.5;color:#1e293b}.fd{display:grid;grid-template-columns:1fr 1fr;gap:2.4mm 5mm}.fd>div{border-top:1.6px solid ${OR};padding-top:1.5mm;break-inside:avoid}.fd h4{margin:0 0 .6mm;font-size:8.8pt;line-height:1.3}.fd p{margin:0;font-size:7.5pt;line-height:1.45}
.sec{margin:5mm 0 1.6mm}.sm{display:grid;gap:0;margin:0;padding:0;list-style:none}.sm li{display:grid;grid-template-columns:21mm 1fr;gap:3mm;padding:1.25mm 0;border-bottom:1px solid #e3e8ef;font-size:7.5pt;line-height:1.42}.sm li:last-child{border:0}.sm b{color:${NV}}.sm a{color:#1d4a8a;text-decoration:none}
.wt2{margin:0;padding-left:4mm;font-size:7.5pt;line-height:1.5}.wt2 li{margin-bottom:.6mm}.ok{color:${GT};font-weight:700}.no{color:${RD};font-weight:700}
.now{margin:0 0 4mm;padding:2mm 3mm;background:#fff6ef;border-left:3px solid ${OR};font-size:7.6pt;line-height:1.5;color:#1e293b}.wr{margin:-1mm 0 2.4mm;font-size:6.9pt;color:#64748b}.nw{margin-bottom:3mm}.late{color:${RD};font-size:6.4pt}.ab{background:#f2f5fa;border-left:3px solid ${OR};padding:2.2mm 3.4mm;font-size:6.9pt;margin-top:5mm}.gsvg{width:100%;display:block}`;

/* ── pieces ───────────────────────────────────────────────────────────── */
const voiceBar = (sp, n) => VOICES.filter(([k]) => sp[k]).map(([k, , c]) => `<i style="width:${((100 * sp[k]) / n).toFixed(1)}%;background:${c}"></i>`).join('');
const splitBar = (p, q) => `<div class="bar"><i style="width:${Math.round((100 * p) / (p + q))}%;background:${GR}"></i><i style="width:${Math.round((100 * q) / (p + q))}%;background:${RD}"></i></div>`;
const heading = (tag, a, b) => `<div class="tag">${esc(tag)}</div><h2>${esc(a)}${b ? `<br><em>${esc(b)}</em>` : ''}</h2>`;

/** The fact on the right of a card's title. */
const cardFact = (i) => {
    if (i.neutral.items >= 3) return `<b>${i.neutral.items} more</b> reports take no side${i.neutral.views >= 1000 ? `, with ${kilo(i.neutral.views)} views` : ''}`;
    if (i.focus && i.focus.n / i.items >= 0.2) return `<b>${say(i.focus.name)}</b> named in ${i.focus.n} of ${i.items} items`;
    if (i.public_n >= 3 && i.public_n / i.items >= 0.35 && i.public_n < i.items) return `<b>${i.public_n} of ${i.items}</b> items come from the public`;
    if (i.peak) return `<b>${dm(i.peak.day)}</b> was the busiest day, with ${i.peak.n} items`;
    if (i.focus) return `<b>${say(i.focus.name)}</b> named in ${i.focus.n} of ${i.items} items`;
    return '';
};
const gridFact = (i) => {
    const day = i.peak ? `busiest day ${dm(i.peak.day)}` : `${i.accounts} ${plural(i.accounts, 'account')}`;
    return i.neutral.items >= 3 ? `${cap(day)}; ${i.neutral.items} more reports take no side` : cap(day) + (i.peak ? `, ${i.peak.n} items` : '');
};

const card = (i, showHeadlines) => {
    const pos = i.side === 'pos';
    const sh = (k, label, extra = '') => `<div class="sh">${ico(k)}<b>${label}</b>${extra}</div>`;
    const stat = (k, n, label) => `<div class="bx st">${ico(k)}<b>${fmt(n)}</b><span>${label}</span></div>`;
    const span = (i.span.from !== i.span.to ? `${dm(i.span.from)} – ` : '') + dm(i.span.to);
    const examples = i.examples.map((e) => `<li><span><a href="${esc(e.url)}"><b>${dm(e.day)} · ${say(e.who)}</b></a> ${say(e.text)}</span><em>${e.eng ? fmt(e.eng) : ''}</em></li>`).join('');
    // The first sentence names the source post, so it links to it.
const sourced = (t) => { const one = i.source?.url && (t.match(/^From .*?(?:\d|\))\.(?= |$)/) || [])[0]; return one ? `<a href="${esc(i.source.url)}">${say(one)}</a>${say(t.slice(one.length))}` : say(t); };
    const advice = pos
        ? `${sh('horn', i.message_kind === 'post' ? 'Post to share' : 'Message to use')}<div class="sb"><p class="ms">${say(i.message)}</p></div>${sh('bulb', 'How to use it')}<div class="sb"><p>${sourced(i.how)}</p></div>`
        : `${sh('swap', 'Turn it into')}<div class="sb"><p class="ms">${say(i.turn)}</p><p>${sourced(i.reply)}</p></div><div class="av">${sh('ban', 'Avoid')}<div class="sb"><p>${say(i.avoid)}</p></div></div>`;
    return `<div class="bc${pos ? '' : ' neg'}"><div class="bl"><div class="tp"><i>${i.code}</i>${ico(i.icon)}</div><b>${i.items}</b><span>evidence ${plural(i.items, 'item')}</span>${i.views >= 100 ? `<b class="s">${kilo(i.views)}</b><span>views</span>` : i.interactions ? `<b class="s">${kilo(i.interactions)}</b><span>interactions</span>` : ''}</div>
<div class="br"><div class="bt"><h3>${esc(i.title)}</h3><span>${cardFact(i)}</span></div>
<div class="b1">${stat('msg', i.posts, plural(i.posts, 'post'))}${showHeadlines ? stat('news', i.headlines, plural(i.headlines, 'headline')) : ''}${stat('users', i.accounts, plural(i.accounts, 'account'))}<div class="bx wh${Object.keys(i.speakers).length > 4 ? ' v5' : ''}"><div class="wt">${ico('mic')}<b>Who is speaking</b><div class="vl">${voiceBar(i.speakers, i.items)}</div></div><div class="wt"><div class="who">${VOICES.filter(([k]) => i.speakers[k]).map(([k, l, c]) => `<span><i style="background:${c}"></i>${l} ${i.speakers[k]}</span>`).join('')}</div><em>${span}</em></div></div></div>
<div class="b2"><div class="bx">${sh('info', pos ? 'What it is about' : 'What critics say')}<div class="sb"><p>${say(i.about)}</p></div></div><div class="bx">${sh('list', 'Examples', i.examples.some((e) => e.eng) ? '<em>Interactions</em>' : '')}<div class="sb"><ul class="ex">${examples}</ul></div></div><div class="bx gb">${advice}</div></div></div></div>`;
};

const instanceGrid = (list, withReach) => {
    const row = (i) => `<div class="pi"><i>${i.code}</i><div class="pt"><b>${esc(i.title)}</b><span>${i.side === 'pos' ? gridFact(i) : `→ ${say(i.turn)}`}</span></div><div class="pn"><b>${i.items}</b><span>items</span></div>${withReach ? `<div class="pn e"><b>${kilo(i.views || i.interactions)}</b><span>${i.views ? 'views' : 'interactions'}</span></div>` : ''}</div>`;
    return `<div class="g2" style="grid-template-rows:repeat(${Math.ceil(list.length / 2)},auto)${list.length === 1 ? ';grid-template-columns:1fr' : ''}">${list.map(row).join('')}</div>`;
};

const trendChart = ({ rows }) => {
    const n = rows.length; const step = 316 / n; const w = Math.min(15, step * 0.37);
    const max = Math.max(1, ...rows.map((r) => Math.max(r.pos, r.neg)));
    const fs2 = n > 10 ? 6.6 : 7.4;
    return `<svg class="gsvg" viewBox="0 0 322 108"><line x1="2" x2="320" y1="94" y2="94" stroke="#cbd5e1"/>${rows.map((r, i) => {
        const x = 3 + i * step + (step - 2 * w - 1) / 2;
        return [[0, r.pos, GR], [1, r.neg, RD]].map(([q, v, c]) => {
            const h = (78 * v) / max;
            return `<rect x="${(x + q * (w + 1)).toFixed(1)}" y="${(94 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${c}"/><text x="${(x + q * (w + 1) + w / 2).toFixed(1)}" y="${(91 - h).toFixed(1)}" text-anchor="middle" font-size="${fs2}" font-weight="700" fill="${NV}">${v}</text>`;
        }).join('') + `<text x="${(x + w).toFixed(1)}" y="104" text-anchor="middle" font-size="${fs2}" fill="${SL}">${dm(r.from)}</text>`;
    }).join('')}</svg>`;
};

/* ── the document ─────────────────────────────────────────────────────── */
const buildEventNarrativeHtml = (d) => {
    const { from, to } = d.period; const T = d.totals;
    const month = `${MONTHS[Number(to.slice(5, 7)) - 1]} ${to.slice(0, 4)}`;
    const range = from === to ? dmy(to) : `${dmy(from)} – ${dmy(to)}`;
    const P = d.positive; const N = d.negative; const party = d.party.name.replace(/ Party$/, '');
    const hasNews = T.headlines > 0;
    /** "2 Jan 2027, 9:32 pm" in Indian time. */
    const clock = (iso) => { const t = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000); const h = t.getUTCHours(); return `${dmy(t.toISOString().slice(0, 10))}, ${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
    const loose = (k) => (k > 0 ? `; ${fmt(k)} more ${plural(k, 'fits', 'fit')} no card` : '');
    const unread = d.review.unchecked; const waiting = d.review.waiting;
    const readNote = (unread ? `${fmt(unread)} of ${fmt(d.review.of)} items have not been reviewed yet; they carry the automatic label, which is often wrong.` : 'Every item counted here has been reviewed one by one.') + (waiting ? ` ${fmt(waiting)} more ${plural(waiting, 'has', 'have')} no label yet and ${plural(waiting, 'is', 'are')} not counted.` : '');
    const pages = [];
    const page = (body, top, cls = '') => pages.push({ body, top, cls });
    const coming = (n, one) => `${NUMBER[n] || n} ${plural(n, one)}`;

    /* 1 — at a glance */
    const share = T.support_share; const topP = P[0]; const topN = N[0];
    const boxes = [
        topP && ['Most supported subject', `${say(topP.title)}, with ${topP.items} items (${topP.code}).`],
        topN && ['Most criticised subject', `${say(topN.title)}, with ${topN.items} items (${topN.code}).`],
        P.length && ['Who gives the support', `${party} side and government ${share.party}%, public ${share.public}%, media ${share.media}%.`],
    ].filter(Boolean);
    const all = T.posts + T.replies + T.headlines;
    const rivalOnly = all - T.supporting - T.criticising - T.neutral;
    page(`<div class="hero"><div class="hr"><div class="lg">${img('app-logo.png')}<span>${esc(APP_NAME).replace(/ (\S+ \S+)$/, '<br>$1')}</span></div><div class="lg"><div class="cf">NARRATIVE BRIEF · CONFIDENTIAL<br><b>${month.toUpperCase()}</b></div><div class="chip">${img('company-logo.png')}</div></div></div>
<div class="otag">${esc(APP_NAME)} · ${d.review.draft ? `DRAFT · ${fmt(unread)} ITEMS NOT REVIEWED YET` : 'PREPARED FOR THE PARTY'}</div><h1>${say(d.event.title)}: <em>positive and negative instances</em></h1>
<p class="sub">${esc(d.party.name)}${d.event.location ? ` — ${say(d.event.location)}` : ''} · ${range} · ${fmt(T.posts)} posts, ${fmt(T.replies)} replies${hasNews ? ` and ${fmt(T.headlines)} ${plural(T.headlines, 'headline')}` : ''} in ${joinList(T.languages)}</p>
<div class="kpi"><div><b>${fmt(all)}</b><span>Posts and replies on this topic</span><small>${fmt(T.neutral)} take no side${rivalOnly ? `; ${fmt(rivalOnly)} only about a rival` : ''}</small></div><div><b>${fmt(T.supporting)}</b><span>Support ${party}</span><small>${kilo(T.support_views)} views</small></div><div><b>${fmt(T.criticising)}</b><span>Criticise ${party}</span><small>${kilo(T.critic_views)} views</small></div><div><b>${kilo(T.neutral_views)}</b><span>Views on neutral reports</span><small>news that states the facts without a side</small></div></div></div>
${heading('AT A GLANCE', P.length ? `${coming(P.length, 'positive instance')} to use` : 'What people are saying', N.length ? `and ${coming(N.length, 'issue').toLowerCase()} to turn around` : '')}
${d.verdict ? `<p class="vd">${say(d.verdict)}</p>` : ''}
<p class="now"><b>Count on ${clock(d.generated_at)}.</b> ${say(d.standing)} ${readNote}</p>
${P.length ? `<div class="card pg"><div class="ph"><h3 style="color:${GT}">Positive instances</h3><small>Posts and replies that directly support ${party}${loose(d.loose.pos)}</small></div>${instanceGrid(P, true)}</div>` : ''}
${N.length ? `<div class="card pg ng"><div class="ph"><h3 style="color:${RD}">Negative instances, and what to turn them into</h3><small>${fmt(T.criticising)} items${T.negative_rival_share ? `, ${T.negative_rival_share}% from the YSRCP side` : ''}${loose(d.loose.neg)}</small></div>${instanceGrid(N, false)}</div>` : ''}
${d.verdict ? '' : `<div class="row b3">${boxes.map(([h, p]) => `<div><h4>${h}</h4><p>${p}</p></div>`).join('')}</div>`}`);

    /* 2 — what it means */
    const forAgainst = (rows, head) => `<table><tr><th>${head}</th><th></th><th class="n">For</th><th class="n">Against</th></tr>${rows.map((r) => `<tr><td><b>${say(r.name)}</b></td><td style="width:27mm">${splitBar(r.pos, r.neg)}</td><td class="n" style="color:${GT}">${r.pos}</td><td class="n" style="color:${RD}">${r.neg}</td></tr>`).join('')}</table>`;
    const story = d.timeline.length ? `<h4 class="sec">How it unfolded</h4><ul class="sm">${d.timeline.map((t) => `<li><b>${say(t.when)}</b><span>${say(t.text)}${t.url ? ` <a href="${esc(t.url)}">${say(t.source || 'Source')}</a>` : ''}</span></li>`).join('')}</ul>` : '';
    const findings = `<div class="fd">${d.findings.map((f) => `<div><h4>${say(f.title)}</h4><p>${say(f.text)}</p></div>`).join('')}</div>`;
    const facts = d.facts.length ? `<h4 class="sec">What is known, and what is only claimed</h4><table class="airy"><tr><th style="width:44mm">Point</th><th style="width:20mm">Status</th><th>Position</th></tr>${d.facts.map((f) => `<tr><td><b>${say(f.point)}</b></td><td class="${f.ok ? 'ok' : f.ok === false ? 'no' : ''}">${say(f.status)}</td><td>${say(f.text)}${f.url ? ` <a href="${esc(f.url)}">${say(f.source || 'Source')}</a>` : ''}</td></tr>`).join('')}</table>` : '';
    const ground = d.confirm.length ? `<h4 class="sec">To confirm on the ground</h4><table class="airy"><tr><th style="width:64mm">Question</th><th>Who can answer it</th></tr>${d.confirm.map((c) => `<tr><td><b>${say(c.ask)}</b></td><td>${say(c.who)}</td></tr>`).join('')}</table>${d.checked ? `<div class="ab"><b>How this report was checked.</b> ${say(d.checked)}</div>` : ''}` : '';
    const rich = d.timeline.length > 0;
    const written = d.reviewed_at ? `<p class="wr">Written after reading the posts up to ${clock(d.reviewed_at)}. The figures in it are today’s.</p>` : '';
    const S = d.since;
    const fresh = S ? `<div class="card cream nw"><h3>New since this was written: ${fmt(S.n)} ${plural(S.n, 'item')}</h3><small>${fmt(S.pos)} for, ${fmt(S.neg)} against, ${fmt(S.neutral)} without a side${S.grew.length ? `. Added to: ${joinList(S.grew.map((g) => `${say(g.short)} (${g.code}) +${g.n}`))}` : ''}</small><ul class="ex">${S.posts.map((x) => `<li><span><a href="${esc(x.url)}"><b>${dm(x.day)} · ${say(x.who)}</b></a> ${say(x.text)}</span><em>${x.side}${x.read ? '' : ', not reviewed'}</em></li>`).join('')}</ul></div>` : '';
    if (rich) page(`${heading('THE INSIGHT', 'What this topic tells us', d.event.insight || 'the story behind the numbers')}${written}${fresh}${findings}${story}${ground ? '' : facts}`, ['INSIGHT', 'WHAT LIES BEHIND THE NUMBERS']);
    if (ground) page(`${heading('GROUND CHECK', 'How far this can be trusted', 'what is confirmed, and what still needs a person on the spot')}${facts}${ground}`, ['GROUND CHECK', 'WHAT IS CONFIRMED AND WHAT IS NOT']);

    /* the cards, four to a page */
    const about = (list) => {
        const names = list.map((i) => i.short);
        for (const k of [3, 2]) if (names.length >= k && joinList(names.slice(0, k)).length <= 56) return cap(joinList(names.slice(0, k)));
        return cap(names[0]);
    };
    const nums = (a, b, side) => (a === b ? `${side} instance ${a}` : `${side} instances ${span2(a, b)}`);
    const cards = (list, side, tag, top) => {
        for (let k = 0; k < list.length; k += 4) {
            const part = list.slice(k, k + 4);
            page(`${heading(tag, nums(k + 1, k + part.length, side), about(part))}${part.map((i) => card(i, hasNews)).join('')}`, top, part.length <= 3 ? 'few' : '');
        }
    };
    cards(P, 'Positive', 'POSITIVE INSTANCES · WHAT SUPPORTS THE PARTY', ['POSITIVE', 'WHAT SUPPORTS THE PARTY']);
    cards(N, 'Negative', 'NEGATIVE INSTANCES · CONVERT TO POSITIVE', ['NEGATIVE', 'WHAT IS SAID AGAINST THE PARTY']);

    /* who is talking */
    const panels = [
        `<div class="card"><h3>Who supports and who criticises</h3><small>All ${fmt(T.supporting + T.criticising)} items that take a side</small>${forAgainst(d.voices.map((v) => ({ ...v, name: VOICES.find(([k]) => k === v.key)[1] })), 'Speaker')}</div>`,
        d.trend.rows.length >= 3
            ? `<div class="card"><h3>${d.trend.size === 1 ? 'Day by day' : 'Week by week'}</h3><small>Items for and against ${party}</small>${trendChart(d.trend)}<div class="lgd"><span><i style="background:${GR}"></i>For</span><span><i style="background:${RD}"></i>Against</span></div></div>`
            : `<div class="card"><h3>Platform by platform</h3><small>The same items, by where they were posted</small>${forAgainst(d.platforms, 'Platform')}</div>`,
        d.leaders.length >= 2 && `<div class="card"><h3>Leader by leader</h3><small>Items that name each leader and take a side</small>${forAgainst(d.leaders, 'Leader')}</div>`,
        d.seen.length >= 2 && `<div class="card cream"><h3>Most seen accounts</h3><small>By views of their posts on this topic, all sides</small><table><tr><th>Account</th><th class="n">Posts</th><th class="n">Views</th><th class="n">For</th><th class="n">Against</th></tr>${d.seen.map((o) => `<tr><td><b>${say(o.name.length > 27 ? `${o.name.slice(0, 26).trim()}…` : o.name)}</b></td><td class="n">${o.all}</td><td class="n">${fmt(o.views)}</td><td class="n" style="color:${GT}">${o.pos}</td><td class="n" style="color:${RD}">${o.neg}</td></tr>`).join('')}</table></div>`,
    ].filter(Boolean);
    const talk = [panels.slice(0, 2), panels.slice(2)].filter((r) => r.length).map((r) => `<div class="row">${r.join('')}</div>`).join('');
    if (!d.actions.length) page(`${heading('THE CONVERSATION', 'Who is talking about it', 'who supports, who criticises and when')}${rich ? '' : fresh}${talk}${rich ? '' : `<h4 class="sec">What the numbers say</h4>${findings}`}`, ['OVERVIEW', 'WHO IS SPEAKING']);

    /* last — what to do, and method */
    const method = `<div class="ab"><b>How the evidence was counted.</b> One evidence item is one public post, one reply${hasNews ? ' or one news headline' : ''} collected on this topic, dated ${from === to ? dLong(to) : `${dLong(from, from.slice(0, 4) !== to.slice(0, 4))} to ${dLong(to)}`}. Views are shown where the platform gives them; Facebook does not. The counts show how often a subject was raised in what we collected. They are not a survey of public opinion. Made on ${clock(d.generated_at)} from the posts collected by then. ${readNote}</div>`;
    if (d.actions.length) {
        page(`${heading('NEXT STEPS', 'What to do now', 'who should act, and by when')}
<div class="card" style="padding:3.2mm 3.8mm"><table class="airy"><tr><th style="width:36mm">Who</th><th>What to do</th><th style="width:20mm">By</th><th style="width:16mm">Answers</th></tr>${d.actions.map((a) => `<tr><td><b>${say(a.who)}</b></td><td>${say(a.what)}</td><td style="white-space:nowrap">${say(a.when)}${a.passed ? '<br><i class="late">date passed</i>' : ''}</td><td>${say(a.code)}</td></tr>`).join('')}</table></div>
${d.watch.length ? `<h4 class="sec">Signs that it is growing</h4><ul class="wt2">${d.watch.map((w) => `<li>${say(w)}</li>`).join('')}</ul>` : ''}<h4 class="sec">Who is talking about it</h4>${talk}${method}`, ['NEXT STEPS', 'WHO ACTS, AND WHEN']);
    } else pages[pages.length - 1].body += method;

    const pad = (n) => String(n).padStart(2, '0');
    const body = pages.map((p, i) => `<section class="${p.cls}">${p.top ? `<div class="top"><span><b>${pad(i + 1)} · ${p.top[0]}</b> ${p.top[1]}</span>${img('company-logo.png')}</div>` : ''}<div class="fit">${p.body}</div><footer><span>${esc(APP_NAME)} · Narrative Brief · ${say(d.event.title)} · ${month} · Confidential</span><b>${pad(i + 1)}</b></footer></section>`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.event.title)}: Narrative Brief, ${range}</title><style>${CSS}</style></head><body>${body}</body></html>`;
};

module.exports = { buildEventNarrativeHtml };
