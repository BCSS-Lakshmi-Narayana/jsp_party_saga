/**
 * politicalReportController — the two client reports.
 *
 * GET /api/cm-dashboard/political-report?type=executive|politician&from=YYYY-MM-DD&to=YYYY-MM-DD[&leader=Name]
 *
 *   executive   Executive Brief (2–3 pages); `leader` optional (focus on one leader).
 *   politician  Politician Sentiment Report (4–6 pages); `leader` required.
 *
 * The figures come from services/politicalReportService; the layout is built
 * in the browser (frontend/src/lib/politicalReports.js) and rendered to PDF by
 * the existing /brief/pdf endpoint.
 */
const { buildPoliticalReport } = require('../services/politicalReportService');

const TYPES = new Set(['executive', 'politician']);

const getPoliticalReport = async (req, res) => {
    const type = String(req.query.type || 'executive').toLowerCase();
    if (!TYPES.has(type)) return res.status(400).json({ message: `Unknown report type: ${type}` });
    try {
        const data = await buildPoliticalReport({
            type,
            from: req.query.from,
            to: req.query.to,
            leader: String(req.query.leader || '').trim() || null,
        });
        return res.json(data);
    } catch (err) {
        if (err.status) return res.status(err.status).json({ message: err.message });
        console.error(`[PoliticalReport] ${type} failed: ${err.stack || err.message}`);
        return res.status(500).json({ message: 'Report could not be built.' });
    }
};

module.exports = { getPoliticalReport };
