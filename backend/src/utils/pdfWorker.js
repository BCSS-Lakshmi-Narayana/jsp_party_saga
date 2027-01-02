/**
 * pdfWorker — draws one PDF in its own process, then exits (started by htmlToPdf).
 *
 * The PDF browser needs a reply from Node for every step. Inside the backend those replies
 * wait behind fetching and analysis, and a busy backend made the page time out after 45 s.
 */
const { renderPdf } = require('../controllers/briefPdfController');

process.on('disconnect', () => process.exit(1)); // backend stopped: do not leave a browser behind
process.once('message', async ({ html, options }) => {
    let reply;
    try { reply = { pdf: await renderPdf(html, options) }; } catch (e) { reply = { error: e.message }; }
    process.send(reply, () => process.exit(0));
});
