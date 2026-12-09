/**
 * boothAppRoutes — Booth Coordinator mobile app API.  Mounted at /api/booth-app.
 *
 * Tokens:
 *   coordinator / volunteer (POST /auth/login)  → the field-app routes (own seat + booths)
 *   supervisor  (POST /auth/login, read-only)   → /data/* and every GET under /admin/*
 *   Saga superadmin web token                   → /data/*, /admin/* (reads AND writes)
 *
 * See controllers/boothAppController.js; API reference and Postman collection
 * in docs/booth_app/ at the repo root.
 */
const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const c = require('../controllers/boothAppController');

const router = express.Router();
const superadminOnly = [protect, authorize('superadmin', 'super_admin')];

/* ── read everything: every seat, booth and voter (supervisor or Saga superadmin) ── */
const data = express.Router();
data.use(c.protectReader);
data.get('/constituencies', c.dataConstituencies);
data.get('/constituencies/:constituency', c.dataConstituency);
data.get('/constituencies/:constituency/booths', c.dataBooths);
data.get('/constituencies/:constituency/booths/:part/voters', c.dataBoothVoters);
data.get('/constituencies/:constituency/voters', c.dataSeatVoters);
data.get('/constituencies/:constituency/export', c.dataExport);
data.get('/voters/:voterRef', c.dataVoter);
router.use('/data', data);

/* ── Saga admin: reads open to supervisors, writes superadmin only ── */
const admin = express.Router();
admin.get('/seats', c.protectReader, c.adminSeats);
admin.get('/coordinators', c.protectReader, c.listCoordinators);
admin.get('/surveys', c.protectReader, c.listSurveys);
admin.get('/surveys/:id/responses', c.protectReader, c.surveyResponses);
admin.get('/progress', c.protectReader, c.adminProgress);
admin.get('/additions', c.protectReader, c.adminAdditions);
admin.get('/activity', c.protectReader, c.adminActivity);
admin.post('/coordinators', ...superadminOnly, c.createCoordinator);
admin.put('/coordinators/:id', ...superadminOnly, c.updateCoordinator);
admin.delete('/coordinators/:id', ...superadminOnly, c.deactivateCoordinator);
admin.post('/surveys', ...superadminOnly, c.createSurvey);
admin.put('/surveys/:id', ...superadminOnly, c.updateSurvey);
router.use('/admin', admin);

/* ── Booth Coordinator field app ─────────────────────────────────── */
router.post('/auth/login', c.login);
router.use(c.protectCoordinator);
router.get('/me', c.me);
router.post('/auth/change-password', c.changePassword);
router.use(c.blockSupervisor);
router.get('/booths', c.myBooths);
router.get('/booths/:part/dashboard', c.boothDashboard);
router.get('/booths/:part/voters', c.boothVoters);
router.post('/booths/:part/voters', c.addVoter);
router.get('/booths/:part/additions', c.listAdditions);
router.get('/booths/:part/households', c.households);
router.get('/booths/:part/report', c.boothReport);
router.post('/voters/status/bulk', c.bulkVoterStatus);
router.get('/voters/:voterRef', c.voterDetail);
router.put('/voters/:voterRef/status', c.updateVoterStatus);
router.get('/surveys', c.mySurveys);
router.post('/surveys/:surveyId/responses', c.submitSurvey);
router.post('/activity', c.logActivity);
router.get('/activity', c.myActivity);
router.get('/seat/issues', c.seatIssues);

module.exports = router;
