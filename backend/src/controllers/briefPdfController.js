/**
 * briefPdfController — turn a built brief into a PDF.
 *
 * ── WHY SERVER-SIDE, AND WHY PUPPETEER ───────────────────────────────
 * The report is a document: tables, page-break rules, a print stylesheet.
 * The client-side options rasterise it — html2canvas screenshots the DOM,
 * so the text stops being text. It cannot be selected, searched or copied,
 * tables blur at print resolution, and the file is several times larger.
 * For something a client reads and quotes from, that is the wrong trade.
 *
 * Puppeteer drives the same Chrome print engine the "Print / Save as PDF"
 * button uses, so the output is identical to what the user would get by
 * hand — real text, real page breaks, the `@media print` rules already in
 * the report honoured — without nine manual print dialogs.
 *
 * ── WHY IT ACCEPTS HTML RATHER THAN REBUILDING IT ────────────────────
 * The report builder lives in the frontend and is already the single
 * source of truth for what a brief looks like. Rebuilding it here would
 * create a second implementation to drift. The client sends the exact
 * document it would otherwise have downloaded.
 *
 * ── THE RISK THAT CREATES, AND WHAT IS DONE ABOUT IT ─────────────────
 * Rendering caller-supplied HTML in a real browser is how SSRF happens:
 * a crafted page can ask the server to fetch anything the server can
 * reach, including cloud metadata endpoints. So:
 *
 *   · the route sits behind `protect`, as the rest of the dashboard does;
 *   · request interception blocks every network request except the font
 *     stylesheet the report's own `@import` needs;
 *   · JavaScript is disabled in the page — the report is static markup
 *     and has no need of it;
 *   · the page gets a hard timeout and the browser is always closed.
 */
const puppeteer = require('puppeteer');
const { embedFonts } = require('../utils/pdfFonts');

/** Only what the report's own stylesheet needs. Everything else is refused. */
const ALLOWED_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

const MAX_HTML_BYTES = 8 * 1024 * 1024;

/**
 * Which Chrome renders the PDF. Puppeteer's own download can be missing on a
 * server (its cache folder exists but holds no browser), and then every export
 * silently fell back to HTML / browser print. BRIEF_PDF_CHROME_PATH points at a
 * Chrome that IS installed; unset, puppeteer uses its own.
 */
const CHROME_PATH = process.env.BRIEF_PDF_CHROME_PATH || '';
const RENDER_TIMEOUT_MS = 45000;

/**
 * @route POST /api/cm-dashboard/brief/pdf
 * @body  { html: string, filename?: string, footer?: 'page', chrome?: object, layout?: 'deck' }
 *
 * layout 'deck': landscape A4 slides that draw their own header and footer
 * (the CM perception brief); layout 'brief': the same for portrait A4 pages
 * (the 3-page CM brief). No margins and no running header from here.
 */
const renderBriefPdf = async (req, res) => {
    const { html, filename, footer, chrome, layout } = req.body || {};

    if (typeof html !== 'string' || !html.trim()) {
        return res.status(400).json({ message: 'html is required' });
    }
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
        return res.status(413).json({ message: 'Report too large to render' });
    }

    let browser;
    try {
        browser = await puppeteer.launch({
            // headless-shell binaries run in 'shell' mode; a full Chrome in 'new'.
            headless: CHROME_PATH && /headless-shell/i.test(CHROME_PATH) ? 'shell' : 'new',
            ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}),
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
        const page = await browser.newPage();

        // The report is static markup; scripts would only be someone else's.
        await page.setJavaScriptEnabled(false);

        await page.setRequestInterception(true);
        page.on('request', (r) => {
            if (r.url().startsWith('data:')) return r.continue();
            let host;
            try { host = new URL(r.url()).hostname; } catch { return r.abort(); }
            return ALLOWED_HOSTS.has(host) ? r.continue() : r.abort();
        });

        // Fonts are embedded rather than fetched, so Hindi always renders in
        // Noto Sans Devanagari, Telugu in Noto Sans Telugu and Latin in Inter (see utils/pdfFonts).
        await page.setContent(embedFonts(html), { waitUntil: 'networkidle0', timeout: RENDER_TIMEOUT_MS });

        // chrome = { headerLeft, headerRight, footerLeft }: a running header and a
        // "… · Page N of M" footer on every page (the company brief template).
        const ch = chrome && typeof chrome === 'object' ? chrome : null;
        const txt = (v) => String(v || '').slice(0, 200).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const chromeRow = (left, right, extra = '') => `<div style="width:100%;font-size:7.5px;color:#9ca3af;padding:0 13mm;font-family:Arial,sans-serif;display:flex;justify-content:space-between;${extra}"><span>${left}</span><span>${right}</span></div>`;

        const pdf = layout === 'deck' || layout === 'brief' ? await page.pdf({
            width: layout === 'deck' ? '297mm' : '210mm', height: layout === 'deck' ? '210mm' : '297mm', printBackground: true, preferCSSPageSize: true,
            margin: { top: 0, right: 0, bottom: 0, left: 0 }, displayHeaderFooter: false, timeout: RENDER_TIMEOUT_MS,
        }) : await page.pdf({
            format: 'A4',
            printBackground: true,          // the report's colour coding carries meaning
            preferCSSPageSize: false,
            margin: ch ? { top: '17mm', right: '13mm', bottom: '15mm', left: '13mm' } : { top: '14mm', right: '12mm', bottom: '16mm', left: '12mm' },
            displayHeaderFooter: true,
            headerTemplate: ch ? chromeRow(txt(ch.headerLeft), txt(ch.headerRight), 'padding-top:6mm;') : '<div></div>',
            // The company name and a page number on every page, because these
            // get printed and passed around.
            // footer: 'page' = just "Page N of M", centred (the monitoring-report style).
            footerTemplate: ch
                ? chromeRow(txt(ch.footerLeft), 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>')
                : footer === 'page'
                ? '<div style="width:100%;font-size:8px;color:#9ca3af;text-align:center;font-family:Arial,sans-serif;">'
                    + 'Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>'
                : '<div style="width:100%;font-size:8px;color:#9ca3af;padding:0 12mm;'
                + 'font-family:Arial,sans-serif;display:flex;justify-content:space-between;">'
                + '<span>Blue Cloud Softech Solutions Ltd.</span>'
                + '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
            timeout: RENDER_TIMEOUT_MS,
        });

        /**
         * Puppeteer v23+ resolves a Uint8Array, not a Buffer.
         *
         * `res.end()` and `Content-Length` happen to tolerate both, so this
         * would have shipped and only shown up as a subtly wrong byte count
         * or a corrupt download on some Express/Node combinations. Convert
         * once, explicitly, rather than rely on that.
         */
        const body = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
        if (!body.length || body.subarray(0, 4).toString() !== '%PDF') {
            throw new Error('renderer produced something that is not a PDF');
        }

        const safe = String(filename || 'brief').replace(/[^A-Za-z0-9._-]+/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safe}.pdf"`);
        res.setHeader('Content-Length', body.length);
        return res.end(body);
    } catch (err) {
        console.error(`[BriefPdf] render failed: ${err.message}`);
        return res.status(500).json({ message: `PDF render failed: ${err.message}` });
    } finally {
        // Always, including on the timeout path — a leaked Chrome holds
        // hundreds of megabytes and this box runs several other apps.
        if (browser) await browser.close().catch(() => {});
    }
};

module.exports = { renderBriefPdf };
