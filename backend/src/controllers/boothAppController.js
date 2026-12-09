/**
 * boothAppController — API for the Booth Coordinator mobile app.
 * ─────────────────────────────────────────────────────────────────────
 * Mounted at /api/booth-app (routes/boothAppRoutes.js).
 *
 *   App (coordinator token):  login, my booths, booth dashboard, voter list,
 *                             voter detail + household, status write-back
 *                             (single + offline bulk), add voter, households,
 *                             surveys, attendance / activity, booth report,
 *                             seat issues from Saga's social monitoring.
 *   Saga admin (web token):   seats, coordinators, surveys, responses,
 *                             per-booth progress, field additions, activity.
 *
 * Reads the roll through boothVoterService.findCommittedImport — the newest
 * COMMITTED upload for the seat — so the app sees exactly the roll Saga's own
 * Voter Profiles page shows. Collected data lives in models/BoothApp.js.
 *
 * A coordinator sees only their own seat, and only the booths in `parts`
 * (an empty `parts` list = the whole seat, for a seat in-charge).
 */
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { getJwtSecret } = require('../config/jwtSecret');
const { setVerticals } = require('../config/verticals');
const Booth = require('../models/Booth');
const BoothVoter = require('../models/BoothVoter');
const BoothRollImport = require('../models/BoothRollImport');
const Grievance = require('../models/Grievance');
const { findCommittedImport, normalizeConstituencyKey } = require('../services/boothVoterService');
const {
    INTENTIONS, ACTIVITY_TYPES, QUESTION_TYPES,
    BoothCoordinator, BoothVoterStatus, BoothVoterAddition, BoothSurvey, BoothSurveyResponse, BoothActivity,
} = require('../models/BoothApp');

const TOKEN_DAYS = 30;
const MAX_PAGE = 200;
const MAX_BULK = 500;
const HISTORY_KEEP = 50;

/* ── helpers ──────────────────────────────────────────────────────── */
const ok = (res, body = {}, code = 200) => res.status(code).json({ success: true, ...body });
const fail = (res, code, message, extra = {}) => res.status(code).json({ success: false, message, ...extra });
const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
    console.error('[booth-app]', req.method, req.originalUrl, err.message);
    if (err.code === 11000) return fail(res, 409, 'Duplicate record');
    return fail(res, 500, 'Server error');
});
const normMobile = (v) => {
    const d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) return d.slice(2);
    return d.length === 10 ? d : null;
};
const normPhone = (v) => {
    if (v === null || v === '') return null;
    const d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) return d.slice(2);
    return d.length === 10 ? d : undefined; // undefined ⇒ invalid
};
const escapeRx = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isObjectId = (v) => mongoose.Types.ObjectId.isValid(String(v || '')) && String(new mongoose.Types.ObjectId(String(v))) === String(v);
const BAD_HOUSE = new Set(['', '0', '00', '-', '--', 'na', 'n/a', 'nil', 'null', '.']);
const realHouse = (h) => !BAD_HOUSE.has(String(h || '').trim().toLowerCase());
const byOf = (c) => ({ id: c.id, name: c.name, mobile: c.mobile });
const adminOf = (u) => ({ id: u.id, name: u.name || u.email, mobile: u.phone || null });
const pageArgs = (q) => {
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const limit = Math.min(MAX_PAGE, Math.max(1, parseInt(q.limit, 10) || 50));
    return { page, limit, skip: (page - 1) * limit };
};
const publicCoordinator = (c) => ({
    id: c.id, name: c.name, mobile: c.mobile, role: c.role, constituency: c.constituency,
    constituency_key: c.constituency_key, parts: c.parts, is_active: c.is_active, last_login_at: c.last_login_at || null,
});
const voterOut = (v, st) => ({
    voter_ref: String(v._id), part: v.part, sl: v.sl, voter_id: v.voter_id || null, name: v.name,
    relation: v.relation || null, house_no: v.house_no || null, age: v.age ?? null, gender: v.gender,
    status: st ? {
        intention: st.intention || null, phone: st.phone || null, visited: !!st.visited, visited_at: st.visited_at || null,
        notes: st.notes || '', extra: st.extra || {}, updated_at: st.updated_at || null,
        updated_by: st.updated_by ? st.updated_by.name : null,
    } : null,
});
const tallyIntentions = (rows) => {
    const t = { support: 0, opposed: 0, undecided: 0, not_available: 0 };
    for (const r of rows) if (r.intention && t[r.intention] !== undefined) t[r.intention] += 1;
    return t;
};

/* ── seat / booth resolution (cached per request) ─────────────────── */
const seatOf = async (req) => {
    if (req._seat !== undefined) return req._seat;
    const imp = await findCommittedImport(req.bc.constituency);
    req._seat = imp || null;
    return req._seat;
};
/** Resolve :part for the logged-in coordinator: seat roll + permission + booth row. */
const boothFor = async (req, res, rawPart) => {
    const part = Number(rawPart);
    if (!Number.isInteger(part) || part < 1) { fail(res, 400, 'Invalid booth number'); return null; }
    if (req.bc.parts.length && !req.bc.parts.includes(part)) { fail(res, 403, `Booth ${part} is not assigned to you`); return null; }
    const imp = await seatOf(req);
    if (!imp) { fail(res, 404, `No voter roll uploaded for ${req.bc.constituency}`); return null; }
    const booth = await Booth.findOne({ constituency_key: imp.constituency_key, import_id: imp._id, part }).lean();
    if (!booth) { fail(res, 404, `Booth ${part} not found in the ${req.bc.constituency} roll`); return null; }
    return { imp, booth, part, base: { constituency_key: imp.constituency_key, import_id: imp._id, part } };
};

/* ── auth ─────────────────────────────────────────────────────────── */
const attempts = new Map(); // mobile → { n, until }
const login = wrap(async (req, res) => {
    const mobile = normMobile(req.body?.mobile);
    const password = String(req.body?.password || '');
    if (!mobile || !password) return fail(res, 400, 'Mobile number and password are required');
    const a = attempts.get(mobile);
    if (a && a.until > Date.now()) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
    const c = await BoothCoordinator.findOne({ mobile }).select('+password');
    if (!c || !c.is_active || !(await bcrypt.compare(password, c.password))) {
        const n = (a && a.until > Date.now() ? a.n : (a?.n || 0)) + 1;
        attempts.set(mobile, { n, until: n >= 5 ? Date.now() + 10 * 60000 : 0 });
        return fail(res, 401, 'Invalid mobile number or password');
    }
    attempts.delete(mobile);
    c.last_login_at = new Date(); await c.save();
    const token = jwt.sign({ bc_id: c.id, typ: 'booth_coordinator' }, getJwtSecret(), { expiresIn: `${TOKEN_DAYS}d` });
    return ok(res, { token, expires_in_days: TOKEN_DAYS, coordinator: publicCoordinator(c) });
});

/** Middleware: a valid coordinator token (NOT a Saga web token). */
const protectCoordinator = async (req, res, next) => {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return fail(res, 401, 'Not authorized, no token');
    try {
        const d = jwt.verify(h.slice(7), getJwtSecret());
        if (d.typ !== 'booth_coordinator') return fail(res, 401, 'Not a booth coordinator token');
        const c = await BoothCoordinator.findOne({ id: d.bc_id, is_active: true }).lean();
        if (!c) return fail(res, 401, 'Account not found or deactivated');
        req.bc = c;
        setVerticals([c.vertical || 'cg']);
        return next();
    } catch (e) {
        return fail(res, 401, 'Not authorized, token invalid or expired');
    }
};

const me = wrap(async (req, res) => {
    const imp = await seatOf(req);
    return ok(res, {
        coordinator: publicCoordinator(req.bc),
        seat: imp ? { constituency: imp.constituency, constituency_key: imp.constituency_key, roll_year: imp.roll_year, booths_total: imp.booths_total, voters_total: imp.voters_total } : null,
    });
});

const changePassword = wrap(async (req, res) => {
    const { old_password: oldPw, new_password: newPw } = req.body || {};
    if (!newPw || String(newPw).length < 6) return fail(res, 400, 'New password must be at least 6 characters');
    const c = await BoothCoordinator.findOne({ id: req.bc.id }).select('+password');
    if (!(await bcrypt.compare(String(oldPw || ''), c.password))) return fail(res, 401, 'Current password is wrong');
    c.password = await bcrypt.hash(String(newPw), 10); await c.save();
    return ok(res, { message: 'Password changed' });
});

/* ── booths ───────────────────────────────────────────────────────── */
const myBooths = wrap(async (req, res) => {
    const imp = await seatOf(req);
    if (!imp) return fail(res, 404, `No voter roll uploaded for ${req.bc.constituency}`);
    const q = { constituency_key: imp.constituency_key, import_id: imp._id };
    if (req.bc.parts.length) q.part = { $in: req.bc.parts };
    const booths = await Booth.find(q).select('-_id part locality polling_station electors_total voter_count metrics.households').sort({ part: 1 }).lean();
    const st = await BoothVoterStatus.aggregate([
        { $match: { ...q } },
        { $group: { _id: '$part', support: { $sum: { $cond: [{ $eq: ['$intention', 'support'] }, 1, 0] } },
            opposed: { $sum: { $cond: [{ $eq: ['$intention', 'opposed'] }, 1, 0] } },
            undecided: { $sum: { $cond: [{ $eq: ['$intention', 'undecided'] }, 1, 0] } },
            not_available: { $sum: { $cond: [{ $eq: ['$intention', 'not_available'] }, 1, 0] } },
            visited: { $sum: { $cond: ['$visited', 1, 0] } } } },
    ]);
    const byPart = new Map(st.map((s) => [s._id, s]));
    return ok(res, {
        constituency: imp.constituency, roll_year: imp.roll_year,
        booths: booths.map((b) => {
            const s = byPart.get(b.part) || {};
            const marked = (s.support || 0) + (s.opposed || 0) + (s.undecided || 0) + (s.not_available || 0);
            return {
                part: b.part, polling_station: b.polling_station, locality: b.locality,
                total_voters: b.voter_count || b.electors_total || 0, households: b.metrics?.households ?? null,
                support: s.support || 0, opposed: s.opposed || 0, undecided: s.undecided || 0, not_available: s.not_available || 0,
                pending: Math.max(0, (b.voter_count || 0) - marked), visited: s.visited || 0,
            };
        }),
    });
});

const boothDashboard = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const { booth, base } = ctx;
    const [statuses, additions] = await Promise.all([
        BoothVoterStatus.find(base).select('intention visited phone').lean(),
        BoothVoterAddition.countDocuments({ constituency_key: base.constituency_key, part: base.part }),
    ]);
    const t = tallyIntentions(statuses);
    const total = booth.voter_count || booth.electors_total || 0;
    const marked = t.support + t.opposed + t.undecided + t.not_available;
    return ok(res, {
        part: booth.part, polling_station: booth.polling_station, locality: booth.locality,
        total_voters: total,
        electors: { male: booth.electors_male, female: booth.electors_female, third_gender: booth.electors_third_gender, total: booth.electors_total },
        intention: { ...t, pending: Math.max(0, total - marked) },
        visited: statuses.filter((s) => s.visited).length,
        phones_collected: statuses.filter((s) => s.phone).length,
        coverage_pct: total ? Math.round((marked / total) * 100) : 0,
        households: booth.metrics?.households ?? null,
        field_additions: additions,
        demographics: booth.metrics ? {
            age_bands: booth.metrics.age, avg_age: booth.metrics.avgAge, young_pct: booth.metrics.youngPct,
            senior_pct: booth.metrics.seniorPct, gender_ratio: booth.metrics.genderRatio, avg_per_household: booth.metrics.avgPerHousehold,
        } : null,
    });
});

/* ── voters ───────────────────────────────────────────────────────── */
const STATUS_FILTERS = new Set([...INTENTIONS, 'pending', 'visited', 'not_visited', 'all']);
const boothVoters = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const { base } = ctx;
    const { page, limit, skip } = pageArgs(req.query);
    const status = String(req.query.status || 'all').toLowerCase();
    if (!STATUS_FILTERS.has(status)) return fail(res, 400, `status must be one of ${[...STATUS_FILTERS].join(', ')}`);
    const filter = { ...base };
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q) {
        const rx = new RegExp(escapeRx(q));
        filter.$or = [{ name_lc: rx }, { relation_lc: rx }, { house_no_lc: rx }, { voter_id: new RegExp(escapeRx(q), 'i') }];
    }
    const g = String(req.query.gender || '').toLowerCase();
    if (g) filter.gender = { male: 'Male', female: 'Female', third: 'Third' }[g] || { $in: ['Other', 'Unknown'] };
    const amin = parseInt(req.query.age_min, 10); const amax = parseInt(req.query.age_max, 10);
    if (Number.isFinite(amin) || Number.isFinite(amax)) filter.age = { ...(Number.isFinite(amin) ? { $gte: amin } : {}), ...(Number.isFinite(amax) ? { $lte: amax } : {}) };

    const statuses = await BoothVoterStatus.find(base).lean();
    const stBy = new Map(statuses.map((s) => [s.voter_ref, s]));
    const ids = (pred) => statuses.filter(pred).map((s) => new mongoose.Types.ObjectId(s.voter_ref));
    if (INTENTIONS.includes(status)) filter._id = { $in: ids((s) => s.intention === status) };
    else if (status === 'pending') filter._id = { $nin: ids((s) => !!s.intention) };
    else if (status === 'visited') filter._id = { $in: ids((s) => s.visited) };
    else if (status === 'not_visited') filter._id = { $nin: ids((s) => s.visited) };

    const [total, rows] = await Promise.all([
        BoothVoter.countDocuments(filter),
        BoothVoter.find(filter).select('_id part sl voter_id name relation house_no age gender').sort({ sl: 1 }).skip(skip).limit(limit).lean(),
    ]);
    const tabs = { all: ctx.booth.voter_count || 0, ...tallyIntentions(statuses) };
    tabs.pending = Math.max(0, tabs.all - (tabs.support + tabs.opposed + tabs.undecided + tabs.not_available));
    return ok(res, {
        part: ctx.part, status, tabs, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)),
        voters: rows.map((v) => voterOut(v, stBy.get(String(v._id)))),
    });
});

/** Voter + the people at the same house number (when the roll gives a real one). */
const loadVoter = async (req, res) => {
    const ref = String(req.params.voterRef || '');
    if (!isObjectId(ref)) { fail(res, 400, 'Invalid voter_ref'); return null; }
    const imp = await seatOf(req);
    if (!imp) { fail(res, 404, `No voter roll uploaded for ${req.bc.constituency}`); return null; }
    const v = await BoothVoter.findOne({ _id: ref, constituency_key: imp.constituency_key, import_id: imp._id }).lean();
    if (!v) { fail(res, 404, 'Voter not found in your seat'); return null; }
    if (req.bc.parts.length && !req.bc.parts.includes(v.part)) { fail(res, 403, `Booth ${v.part} is not assigned to you`); return null; }
    return { imp, v };
};

const voterDetail = wrap(async (req, res) => {
    const got = await loadVoter(req, res); if (!got) return;
    const { imp, v } = got;
    let household = [];
    const reliable = realHouse(v.house_no);
    if (reliable) {
        household = await BoothVoter.find({ constituency_key: imp.constituency_key, import_id: imp._id, part: v.part, house_no_lc: v.house_no_lc, _id: { $ne: v._id } })
            .select('_id part sl voter_id name relation house_no age gender').sort({ sl: 1 }).limit(40).lean();
    }
    const sts = await BoothVoterStatus.find({ voter_ref: { $in: [String(v._id), ...household.map((h) => String(h._id))] } }).lean();
    const stBy = new Map(sts.map((s) => [s.voter_ref, s]));
    const st = stBy.get(String(v._id));
    return ok(res, {
        voter: voterOut(v, st),
        history: st ? (st.history || []).slice(-10).reverse().map((h) => ({ intention: h.intention, phone: h.phone, visited: h.visited, notes: h.notes, at: h.at, by: h.by?.name })) : [],
        household: { reliable, house_no: v.house_no || null, members: household.map((h) => voterOut(h, stBy.get(String(h._id)))) },
    });
});

/** Validate a status payload; returns { set, error }. */
const statusSet = (body) => {
    const set = {};
    if (body.intention !== undefined) {
        if (body.intention !== null && !INTENTIONS.includes(body.intention)) return { error: `intention must be one of ${INTENTIONS.join(', ')} or null` };
        set.intention = body.intention;
    }
    if (body.phone !== undefined) {
        const p = normPhone(body.phone);
        if (p === undefined) return { error: 'phone must be a 10-digit mobile number' };
        set.phone = p;
    }
    if (body.visited !== undefined) set.visited = !!body.visited;
    if (body.visited_at !== undefined) { const d = new Date(body.visited_at); if (Number.isNaN(d.getTime())) return { error: 'visited_at is not a valid date' }; set.visited_at = d; }
    if (body.notes !== undefined) set.notes = String(body.notes || '').slice(0, 1000);
    if (body.extra !== undefined) {
        if (!body.extra || typeof body.extra !== 'object' || Array.isArray(body.extra)) return { error: 'extra must be an object' };
        set.extra = body.extra;
    }
    if (!Object.keys(set).length) return { error: 'Nothing to update: send intention, phone, visited, visited_at, notes or extra' };
    if (set.visited && !set.visited_at) set.visited_at = new Date();
    return { set };
};

const writeStatus = async (v, set, by) => BoothVoterStatus.findOneAndUpdate(
    { voter_ref: String(v._id) },
    {
        $set: { ...set, updated_by: by },
        $setOnInsert: { constituency_key: v.constituency_key, import_id: v.import_id, part: v.part, sl: v.sl, voter_id: v.voter_id || null },
        $push: { history: { $each: [{ intention: set.intention, phone: set.phone, visited: set.visited, notes: set.notes, at: new Date(), by }], $slice: -HISTORY_KEEP } },
    },
    { upsert: true, new: true },
).lean();

const updateVoterStatus = wrap(async (req, res) => {
    const got = await loadVoter(req, res); if (!got) return;
    const { set, error } = statusSet(req.body || {});
    if (error) return fail(res, 400, error);
    const st = await writeStatus(got.v, set, byOf(req.bc));
    return ok(res, { voter: voterOut(got.v, st) });
});

/** Offline sync: up to 500 status updates in one call; each succeeds or fails on its own. */
const bulkVoterStatus = wrap(async (req, res) => {
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : null;
    if (!updates || !updates.length) return fail(res, 400, 'updates must be a non-empty array');
    if (updates.length > MAX_BULK) return fail(res, 400, `At most ${MAX_BULK} updates per call`);
    const imp = await seatOf(req);
    if (!imp) return fail(res, 404, `No voter roll uploaded for ${req.bc.constituency}`);
    const refs = updates.map((u) => String(u?.voter_ref || '')).filter(isObjectId);
    const voters = new Map((await BoothVoter.find({ _id: { $in: refs }, constituency_key: imp.constituency_key, import_id: imp._id }).lean()).map((v) => [String(v._id), v]));
    const by = byOf(req.bc); const results = [];
    for (const u of updates) {
        const ref = String(u?.voter_ref || '');
        const v = voters.get(ref);
        if (!v) { results.push({ voter_ref: ref, ok: false, error: 'Voter not found in your seat' }); continue; }
        if (req.bc.parts.length && !req.bc.parts.includes(v.part)) { results.push({ voter_ref: ref, ok: false, error: `Booth ${v.part} is not assigned to you` }); continue; }
        const { set, error } = statusSet(u);
        if (error) { results.push({ voter_ref: ref, ok: false, error }); continue; }
        await writeStatus(v, set, by);
        results.push({ voter_ref: ref, ok: true });
    }
    return ok(res, { saved: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results });
});

const households = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const { base } = ctx;
    const { page, limit, skip } = pageArgs(req.query);
    const groups = await BoothVoter.aggregate([
        { $match: base },
        { $group: { _id: '$house_no_lc', house_no: { $first: '$house_no' }, size: { $sum: 1 }, refs: { $push: { $toString: '$_id' } }, names: { $push: '$name' }, first_sl: { $min: '$sl' } } },
        { $sort: { first_sl: 1 } },
    ]);
    const real = groups.filter((x) => realHouse(x.house_no));
    const unknown = groups.filter((x) => !realHouse(x.house_no)).reduce((s, x) => s + x.size, 0);
    const sts = await BoothVoterStatus.find(base).select('voter_ref intention visited').lean();
    const stBy = new Map(sts.map((s) => [s.voter_ref, s]));
    const slice = real.slice(skip, skip + limit).map((x) => {
        const mine = x.refs.map((r) => stBy.get(r)).filter(Boolean);
        return {
            house_no: x.house_no, members: x.size, names: x.names.slice(0, 6),
            ...tallyIntentions(mine), visited: mine.filter((s) => s.visited).length, voter_refs: x.refs,
        };
    });
    return ok(res, { part: ctx.part, households_total: real.length, voters_without_house_no: unknown, page, limit, pages: Math.max(1, Math.ceil(real.length / limit)), households: slice });
});

/* ── voters added in the field ────────────────────────────────────── */
const addVoter = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const b = req.body || {};
    if (!String(b.name || '').trim()) return fail(res, 400, 'name is required');
    if (b.client_ref) {
        const dup = await BoothVoterAddition.findOne({ client_ref: String(b.client_ref) }).lean();
        if (dup) return ok(res, { addition: dup, duplicate: true });
    }
    const phone = b.phone === undefined ? null : normPhone(b.phone);
    if (phone === undefined) return fail(res, 400, 'phone must be a 10-digit mobile number');
    if (b.intention != null && !INTENTIONS.includes(b.intention)) return fail(res, 400, `intention must be one of ${INTENTIONS.join(', ')}`);
    const age = b.age == null || b.age === '' ? null : Number(b.age);
    if (age !== null && (!Number.isInteger(age) || age < 18 || age > 120)) return fail(res, 400, 'age must be 18–120');
    const doc = await BoothVoterAddition.create({
        client_ref: b.client_ref ? String(b.client_ref) : undefined,
        constituency_key: ctx.base.constituency_key, part: ctx.part,
        name: String(b.name).trim(), relation: b.relation || null, house_no: b.house_no || null, age,
        gender: ['Male', 'Female', 'Third', 'Other'].includes(b.gender) ? b.gender : 'Unknown',
        voter_id: b.voter_id || null, phone, intention: b.intention ?? null, notes: String(b.notes || '').slice(0, 1000),
        added_by: byOf(req.bc),
    });
    return ok(res, { addition: doc.toObject() }, 201);
});

const listAdditions = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const rows = await BoothVoterAddition.find({ constituency_key: ctx.base.constituency_key, part: ctx.part }).select('-_id').sort({ created_at: -1 }).limit(500).lean();
    return ok(res, { part: ctx.part, total: rows.length, additions: rows });
});

/* ── surveys ──────────────────────────────────────────────────────── */
const surveyApplies = (s, key, part) => (!s.constituency_keys.length || s.constituency_keys.includes(key))
    && (part == null || !s.parts.length || s.parts.includes(part));
const surveyLive = (s, now = new Date()) => s.is_active && (!s.starts_at || s.starts_at <= now) && (!s.ends_at || s.ends_at >= now);

const mySurveys = wrap(async (req, res) => {
    const imp = await seatOf(req);
    const key = imp ? imp.constituency_key : normalizeConstituencyKey(req.bc.constituency);
    const all = await BoothSurvey.find({ is_active: true }).select('-_id').lean();
    const mine = all.filter((s) => surveyLive(s) && surveyApplies(s, key, null)
        && (!req.bc.parts.length || !s.parts.length || s.parts.some((p) => req.bc.parts.includes(p))));
    return ok(res, { surveys: mine });
});

const validateAnswers = (survey, answers) => {
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return 'answers must be an object { question_id: value }';
    for (const q of survey.questions) {
        const a = answers[q.id];
        const empty = a === undefined || a === null || a === '' || (Array.isArray(a) && !a.length);
        if (empty) { if (q.required) return `"${q.label}" is required`; continue; }
        if (q.type === 'number' && !Number.isFinite(Number(a))) return `"${q.label}" must be a number`;
        if (q.type === 'rating' && !(Number(a) >= 1 && Number(a) <= 5)) return `"${q.label}" must be 1–5`;
        if (q.type === 'yes_no' && typeof a !== 'boolean') return `"${q.label}" must be true or false`;
        if (q.type === 'single_choice' && !q.options.includes(a)) return `"${q.label}" must be one of: ${q.options.join(', ')}`;
        if (q.type === 'multi_choice' && (!Array.isArray(a) || a.some((x) => !q.options.includes(x)))) return `"${q.label}" must be a list from: ${q.options.join(', ')}`;
        if (q.type === 'date' && Number.isNaN(new Date(a).getTime())) return `"${q.label}" must be a date`;
    }
    const unknown = Object.keys(answers).filter((k) => !survey.questions.some((q) => q.id === k));
    if (unknown.length) return `Unknown question id(s): ${unknown.join(', ')}`;
    return null;
};

const submitSurvey = wrap(async (req, res) => {
    const b = req.body || {};
    const survey = await BoothSurvey.findOne({ id: req.params.surveyId }).lean();
    if (!survey || !surveyLive(survey)) return fail(res, 404, 'Survey not found or closed');
    if (b.client_ref) {
        const dup = await BoothSurveyResponse.findOne({ client_ref: String(b.client_ref) }).select('-_id').lean();
        if (dup) return ok(res, { response: dup, duplicate: true });
    }
    let part = Number(b.part); let voterRef = null;
    if (survey.target === 'voter') {
        req.params.voterRef = b.voter_ref;
        const got = await loadVoter(req, res); if (!got) return;
        part = got.v.part; voterRef = String(got.v._id);
    }
    const ctx = await boothFor(req, res, part); if (!ctx) return;
    if (!surveyApplies(survey, ctx.base.constituency_key, part)) return fail(res, 403, 'This survey is not open for your booth');
    const err = validateAnswers(survey, b.answers);
    if (err) return fail(res, 400, err);
    const doc = await BoothSurveyResponse.create({
        client_ref: b.client_ref ? String(b.client_ref) : undefined, survey_id: survey.id,
        constituency_key: ctx.base.constituency_key, part, voter_ref: voterRef, answers: b.answers,
        location: b.location || undefined, submitted_at: b.submitted_at ? new Date(b.submitted_at) : new Date(),
        submitted_by: byOf(req.bc),
    });
    const out = doc.toObject(); delete out._id;
    return ok(res, { response: out }, 201);
});

/* ── attendance + activity ────────────────────────────────────────── */
const logActivity = wrap(async (req, res) => {
    const b = req.body || {};
    if (!ACTIVITY_TYPES.includes(b.type)) return fail(res, 400, `type must be one of ${ACTIVITY_TYPES.join(', ')}`);
    if (b.client_ref) {
        const dup = await BoothActivity.findOne({ client_ref: String(b.client_ref) }).select('-_id').lean();
        if (dup) return ok(res, { activity: dup, duplicate: true });
    }
    let part = null; let key;
    if (b.part != null && b.part !== '') {
        const ctx = await boothFor(req, res, b.part); if (!ctx) return;
        part = ctx.part; key = ctx.base.constituency_key;
    } else {
        const imp = await seatOf(req);
        key = imp ? imp.constituency_key : normalizeConstituencyKey(req.bc.constituency);
    }
    const at = b.at ? new Date(b.at) : new Date();
    if (Number.isNaN(at.getTime())) return fail(res, 400, 'at is not a valid date');
    const doc = await BoothActivity.create({
        client_ref: b.client_ref ? String(b.client_ref) : undefined, coordinator_id: req.bc.id, constituency_key: key, part,
        type: b.type, note: String(b.note || '').slice(0, 1000), count: Number.isFinite(Number(b.count)) ? Number(b.count) : null,
        location: b.location || undefined, at, by: byOf(req.bc),
    });
    const out = doc.toObject(); delete out._id;
    return ok(res, { activity: out }, 201);
});

const myActivity = wrap(async (req, res) => {
    const { page, limit, skip } = pageArgs(req.query);
    const q = { coordinator_id: req.bc.id };
    if (req.query.part) q.part = Number(req.query.part);
    if (req.query.type) q.type = String(req.query.type);
    if (req.query.from || req.query.to) q.at = { ...(req.query.from ? { $gte: new Date(req.query.from) } : {}), ...(req.query.to ? { $lte: new Date(req.query.to) } : {}) };
    const [total, rows] = await Promise.all([BoothActivity.countDocuments(q), BoothActivity.find(q).select('-_id').sort({ at: -1 }).skip(skip).limit(limit).lean()]);
    return ok(res, { total, page, limit, activity: rows });
});

/* ── booth report ─────────────────────────────────────────────────── */
const boothReport = wrap(async (req, res) => {
    const ctx = await boothFor(req, res, req.params.part); if (!ctx) return;
    const { booth, base } = ctx;
    const since = new Date(Date.now() - 30 * 86400000);
    const [statuses, additions, responses, acts] = await Promise.all([
        BoothVoterStatus.find(base).select('voter_ref intention visited phone').lean(),
        BoothVoterAddition.countDocuments({ constituency_key: base.constituency_key, part: base.part }),
        BoothSurveyResponse.countDocuments({ constituency_key: base.constituency_key, part: base.part }),
        BoothActivity.find({ constituency_key: base.constituency_key, part: base.part, at: { $gte: since } }).select('type at coordinator_id by count').lean(),
    ]);
    const total = booth.voter_count || 0;
    const t = tallyIntentions(statuses);
    const marked = t.support + t.opposed + t.undecided + t.not_available;
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
    const hh = await BoothVoter.aggregate([{ $match: base }, { $group: { _id: '$house_no_lc', h: { $first: '$house_no' }, refs: { $push: { $toString: '$_id' } } } }]);
    const stBy = new Map(statuses.map((s) => [s.voter_ref, s]));
    const realHh = hh.filter((x) => realHouse(x.h));
    const hhTouched = realHh.filter((x) => x.refs.some((r) => stBy.get(r)?.intention || stBy.get(r)?.visited)).length;
    const hhSupport = realHh.filter((x) => x.refs.some((r) => stBy.get(r)?.intention === 'support')).length;
    const days = new Set(acts.filter((a) => a.type === 'check_in').map((a) => `${a.coordinator_id}|${new Date(a.at.getTime() + 330 * 60000).toISOString().slice(0, 10)}`));
    const byType = {}; for (const a of acts) byType[a.type] = (byType[a.type] || 0) + 1;
    return ok(res, {
        part: booth.part, polling_station: booth.polling_station, total_voters: total,
        vote_status: {
            support: { count: t.support, pct: pct(t.support) }, opposed: { count: t.opposed, pct: pct(t.opposed) },
            undecided: { count: t.undecided, pct: pct(t.undecided) }, not_available: { count: t.not_available, pct: pct(t.not_available) },
            pending: { count: Math.max(0, total - marked), pct: pct(Math.max(0, total - marked)) },
        },
        visited: statuses.filter((s) => s.visited).length, phones_collected: statuses.filter((s) => s.phone).length,
        household_summary: { households: realHh.length, touched: hhTouched, with_support: hhSupport, voters_without_house_no: hh.filter((x) => !realHouse(x.h)).reduce((s, x) => s + x.refs.length, 0) },
        team_attendance_30d: { check_in_days: days.size, last_check_in: acts.filter((a) => a.type === 'check_in').sort((a, b) => b.at - a.at)[0]?.at || null },
        activity_30d: byType, field_additions: additions, survey_responses: responses,
    });
});

/* ── seat issues (from Saga's social monitoring) ──────────────────── */
const SIDE = { pro_target: 'supportive', pro_target_indirect: 'supportive', anti_target: 'opposing', anti_target_indirect: 'opposing', neutral: 'neutral', unrelated: 'neutral' };
const seatIssues = wrap(async (req, res) => {
    const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 30));
    const seat = String(req.bc.constituency || '').trim();
    const match = {
        is_active: { $ne: false }, post_date: { $gte: new Date(Date.now() - days * 86400000) },
        'detected_location.constituency': new RegExp(`^${escapeRx(seat)}$`, 'i'),
    };
    const rows = await Grievance.find(match).select('analysis.topic analysis.political_stance content.text post_date tweet_url').sort({ post_date: -1 }).limit(2000).lean();
    const topics = new Map(); const tone = { supportive: 0, opposing: 0, neutral: 0 };
    for (const r of rows) {
        const side = SIDE[r.analysis?.political_stance] || 'neutral'; tone[side] += 1;
        const t = r.analysis?.topic; if (!t || t === 'None') continue;
        if (!topics.has(t)) topics.set(t, { topic: t, mentions: 0, supportive: 0, opposing: 0, neutral: 0 });
        const x = topics.get(t); x.mentions += 1; x[side] += 1;
    }
    return ok(res, {
        constituency: seat, days, mentions: rows.length, tone,
        issues: [...topics.values()].sort((a, b) => b.opposing - a.opposing || b.mentions - a.mentions).slice(0, 10),
        recent_complaints: rows.filter((r) => SIDE[r.analysis?.political_stance] === 'opposing').slice(0, 5)
            .map((r) => ({ text: String(r.content?.text || '').replace(/\s+/g, ' ').slice(0, 280), topic: r.analysis?.topic || null, date: r.post_date, url: r.tweet_url || null })),
    });
});

/* ════════════════════════ Saga admin (web token) ════════════════════ */
const adminSeats = wrap(async (req, res) => {
    const imps = await BoothRollImport.find({ status: 'committed' }).select('-_id constituency constituency_key ac_number roll_year booths_total voters_total committed_at').sort({ constituency: 1 }).lean();
    const coord = await BoothCoordinator.aggregate([{ $match: { is_active: true } }, { $group: { _id: '$constituency_key', n: { $sum: 1 } } }]);
    const cBy = new Map(coord.map((c) => [c._id, c.n]));
    return ok(res, { seats: imps.map((s) => ({ ...s, coordinators: cBy.get(s.constituency_key) || 0 })) });
});

const resolveSeatAndParts = async (constituency, parts) => {
    const imp = await findCommittedImport(constituency);
    if (!imp) return { error: `No committed voter roll for "${constituency}". Upload it in Booth Rolls first.` };
    const list = Array.isArray(parts) ? [...new Set(parts.map(Number))] : [];
    if (list.some((p) => !Number.isInteger(p) || p < 1)) return { error: 'parts must be booth numbers' };
    if (list.length) {
        const found = await Booth.find({ constituency_key: imp.constituency_key, import_id: imp._id, part: { $in: list } }).distinct('part');
        const missing = list.filter((p) => !found.includes(p));
        if (missing.length) return { error: `Booth(s) not in the ${imp.constituency} roll: ${missing.join(', ')}` };
    }
    return { imp, parts: list.sort((a, b) => a - b) };
};

const createCoordinator = wrap(async (req, res) => {
    const b = req.body || {};
    const mobile = normMobile(b.mobile);
    if (!String(b.name || '').trim() || !mobile) return fail(res, 400, 'name and a 10-digit mobile are required');
    if (!b.password || String(b.password).length < 6) return fail(res, 400, 'password must be at least 6 characters');
    if (await BoothCoordinator.exists({ mobile })) return fail(res, 409, 'A coordinator with this mobile already exists');
    if (b.role === 'supervisor') {
        // Read-only, every seat: no constituency / booths to resolve.
        const s = await BoothCoordinator.create({
            name: String(b.name).trim(), mobile, password: await bcrypt.hash(String(b.password), 10), role: 'supervisor',
            constituency: 'ALL', constituency_key: '*', parts: [], created_by: adminOf(req.user),
        });
        return ok(res, { coordinator: publicCoordinator(s) }, 201);
    }
    const r = await resolveSeatAndParts(b.constituency, b.parts);
    if (r.error) return fail(res, 400, r.error);
    const c = await BoothCoordinator.create({
        name: String(b.name).trim(), mobile, password: await bcrypt.hash(String(b.password), 10),
        role: b.role === 'volunteer' ? 'volunteer' : 'coordinator',
        constituency: r.imp.constituency, constituency_key: r.imp.constituency_key, parts: r.parts, created_by: adminOf(req.user),
    });
    return ok(res, { coordinator: publicCoordinator(c) }, 201);
});

const listCoordinators = wrap(async (req, res) => {
    const q = {};
    if (req.query.constituency) q.constituency_key = normalizeConstituencyKey(req.query.constituency);
    if (req.query.active !== undefined) q.is_active = String(req.query.active) !== 'false';
    const rows = await BoothCoordinator.find(q).sort({ constituency: 1, name: 1 }).lean();
    return ok(res, { total: rows.length, coordinators: rows.map(publicCoordinator) });
});

const updateCoordinator = wrap(async (req, res) => {
    const c = await BoothCoordinator.findOne({ id: req.params.id });
    if (!c) return fail(res, 404, 'Coordinator not found');
    const b = req.body || {};
    if (b.name !== undefined) c.name = String(b.name).trim();
    if (b.role !== undefined && (b.role === 'supervisor') !== (c.role === 'supervisor')) return fail(res, 400, 'A supervisor cannot be turned into a coordinator (or back); create a new account');
    if (b.role !== undefined && c.role !== 'supervisor') c.role = b.role === 'volunteer' ? 'volunteer' : 'coordinator';
    if (b.is_active !== undefined) c.is_active = !!b.is_active;
    if (c.role !== 'supervisor' && (b.constituency !== undefined || b.parts !== undefined)) {
        const r = await resolveSeatAndParts(b.constituency ?? c.constituency, b.parts ?? c.parts);
        if (r.error) return fail(res, 400, r.error);
        c.constituency = r.imp.constituency; c.constituency_key = r.imp.constituency_key; c.parts = r.parts;
    }
    if (b.password !== undefined) {
        if (String(b.password).length < 6) return fail(res, 400, 'password must be at least 6 characters');
        c.password = await bcrypt.hash(String(b.password), 10);
    }
    await c.save();
    return ok(res, { coordinator: publicCoordinator(c) });
});

const deactivateCoordinator = wrap(async (req, res) => {
    const c = await BoothCoordinator.findOneAndUpdate({ id: req.params.id }, { $set: { is_active: false } }, { new: true }).lean();
    if (!c) return fail(res, 404, 'Coordinator not found');
    return ok(res, { coordinator: publicCoordinator(c) });
});

const cleanQuestions = (qs) => {
    if (!Array.isArray(qs) || !qs.length) return { error: 'questions must be a non-empty array' };
    const out = []; const ids = new Set();
    for (const [i, q] of qs.entries()) {
        const id = String(q.id || `q${i + 1}`);
        if (ids.has(id)) return { error: `Duplicate question id ${id}` };
        ids.add(id);
        if (!QUESTION_TYPES.includes(q.type)) return { error: `Question ${id}: type must be one of ${QUESTION_TYPES.join(', ')}` };
        if (!String(q.label || '').trim()) return { error: `Question ${id}: label is required` };
        const options = Array.isArray(q.options) ? q.options.map(String) : [];
        if (['single_choice', 'multi_choice'].includes(q.type) && options.length < 2) return { error: `Question ${id}: at least 2 options` };
        out.push({ id, type: q.type, label: String(q.label).trim(), label_kn: q.label_kn || undefined, options, required: !!q.required });
    }
    return { questions: out };
};

const createSurvey = wrap(async (req, res) => {
    const b = req.body || {};
    if (!String(b.title || '').trim()) return fail(res, 400, 'title is required');
    const { questions, error } = cleanQuestions(b.questions);
    if (error) return fail(res, 400, error);
    const s = await BoothSurvey.create({
        title: String(b.title).trim(), description: b.description || '',
        constituency_keys: (b.constituencies || []).map(normalizeConstituencyKey).filter(Boolean),
        parts: (b.parts || []).map(Number).filter(Number.isInteger),
        target: b.target === 'booth' ? 'booth' : 'voter', questions, is_active: b.is_active !== false,
        starts_at: b.starts_at ? new Date(b.starts_at) : undefined, ends_at: b.ends_at ? new Date(b.ends_at) : undefined,
        created_by: adminOf(req.user),
    });
    const out = s.toObject(); delete out._id;
    return ok(res, { survey: out }, 201);
});

const listSurveys = wrap(async (req, res) => {
    const rows = await BoothSurvey.find({}).select('-_id').sort({ created_at: -1 }).lean();
    const counts = await BoothSurveyResponse.aggregate([{ $group: { _id: '$survey_id', n: { $sum: 1 } } }]);
    const cBy = new Map(counts.map((c) => [c._id, c.n]));
    return ok(res, { surveys: rows.map((s) => ({ ...s, responses: cBy.get(s.id) || 0 })) });
});

const updateSurvey = wrap(async (req, res) => {
    const s = await BoothSurvey.findOne({ id: req.params.id });
    if (!s) return fail(res, 404, 'Survey not found');
    const b = req.body || {};
    if (b.title !== undefined) s.title = String(b.title).trim();
    if (b.description !== undefined) s.description = String(b.description || '');
    if (b.is_active !== undefined) s.is_active = !!b.is_active;
    if (b.constituencies !== undefined) s.constituency_keys = b.constituencies.map(normalizeConstituencyKey).filter(Boolean);
    if (b.parts !== undefined) s.parts = b.parts.map(Number).filter(Number.isInteger);
    if (b.starts_at !== undefined) s.starts_at = b.starts_at ? new Date(b.starts_at) : undefined;
    if (b.ends_at !== undefined) s.ends_at = b.ends_at ? new Date(b.ends_at) : undefined;
    if (b.questions !== undefined) {
        if (await BoothSurveyResponse.exists({ survey_id: s.id })) return fail(res, 409, 'Survey already has responses; create a new survey to change its questions');
        const { questions, error } = cleanQuestions(b.questions); if (error) return fail(res, 400, error);
        s.questions = questions;
    }
    await s.save();
    const out = s.toObject(); delete out._id;
    return ok(res, { survey: out });
});

const surveyResponses = wrap(async (req, res) => {
    const { page, limit, skip } = pageArgs(req.query);
    const q = { survey_id: req.params.id };
    if (req.query.constituency) q.constituency_key = normalizeConstituencyKey(req.query.constituency);
    if (req.query.part) q.part = Number(req.query.part);
    const [total, rows] = await Promise.all([BoothSurveyResponse.countDocuments(q), BoothSurveyResponse.find(q).select('-_id').sort({ submitted_at: -1 }).skip(skip).limit(limit).lean()]);
    return ok(res, { total, page, limit, responses: rows });
});

/** Per-booth canvass progress for one seat — the app's data, back in Saga. */
const adminProgress = wrap(async (req, res) => {
    if (!req.query.constituency) return fail(res, 400, 'constituency is required');
    const imp = await findCommittedImport(String(req.query.constituency));
    if (!imp) return fail(res, 404, `No committed voter roll for "${req.query.constituency}"`);
    const base = { constituency_key: imp.constituency_key, import_id: imp._id };
    const [booths, st, adds, coords] = await Promise.all([
        Booth.find(base).select('-_id part polling_station voter_count').sort({ part: 1 }).lean(),
        BoothVoterStatus.aggregate([{ $match: base }, { $group: {
            _id: '$part',
            support: { $sum: { $cond: [{ $eq: ['$intention', 'support'] }, 1, 0] } }, opposed: { $sum: { $cond: [{ $eq: ['$intention', 'opposed'] }, 1, 0] } },
            undecided: { $sum: { $cond: [{ $eq: ['$intention', 'undecided'] }, 1, 0] } }, not_available: { $sum: { $cond: [{ $eq: ['$intention', 'not_available'] }, 1, 0] } },
            visited: { $sum: { $cond: ['$visited', 1, 0] } }, phones: { $sum: { $cond: [{ $gt: ['$phone', null] }, 1, 0] } },
            last_update: { $max: '$updated_at' } } }]),
        BoothVoterAddition.aggregate([{ $match: { constituency_key: imp.constituency_key } }, { $group: { _id: '$part', n: { $sum: 1 } } }]),
        BoothCoordinator.find({ constituency_key: imp.constituency_key, is_active: true }).select('name mobile parts').lean(),
    ]);
    const sBy = new Map(st.map((s) => [s._id, s])); const aBy = new Map(adds.map((a) => [a._id, a.n]));
    const rows = booths.map((b) => {
        const s = sBy.get(b.part) || {};
        const marked = (s.support || 0) + (s.opposed || 0) + (s.undecided || 0) + (s.not_available || 0);
        return {
            part: b.part, polling_station: b.polling_station, total_voters: b.voter_count || 0,
            support: s.support || 0, opposed: s.opposed || 0, undecided: s.undecided || 0, not_available: s.not_available || 0,
            pending: Math.max(0, (b.voter_count || 0) - marked), coverage_pct: b.voter_count ? Math.round((marked / b.voter_count) * 100) : 0,
            visited: s.visited || 0, phones: s.phones || 0, field_additions: aBy.get(b.part) || 0, last_update: s.last_update || null,
            coordinators: coords.filter((c) => !c.parts.length || c.parts.includes(b.part)).map((c) => ({ name: c.name, mobile: c.mobile })),
        };
    });
    const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
    return ok(res, {
        constituency: imp.constituency, roll_year: imp.roll_year,
        totals: { booths: rows.length, voters: sum('total_voters'), support: sum('support'), opposed: sum('opposed'), undecided: sum('undecided'), not_available: sum('not_available'), pending: sum('pending'), visited: sum('visited'), phones: sum('phones'), field_additions: sum('field_additions') },
        booths: rows,
    });
});

const adminAdditions = wrap(async (req, res) => {
    const q = {};
    if (req.query.constituency) q.constituency_key = normalizeConstituencyKey(req.query.constituency);
    if (req.query.part) q.part = Number(req.query.part);
    if (req.query.review_status) q.review_status = String(req.query.review_status);
    const { page, limit, skip } = pageArgs(req.query);
    const [total, rows] = await Promise.all([BoothVoterAddition.countDocuments(q), BoothVoterAddition.find(q).select('-_id').sort({ created_at: -1 }).skip(skip).limit(limit).lean()]);
    return ok(res, { total, page, limit, additions: rows });
});

const adminActivity = wrap(async (req, res) => {
    const q = {};
    if (req.query.constituency) q.constituency_key = normalizeConstituencyKey(req.query.constituency);
    if (req.query.part) q.part = Number(req.query.part);
    if (req.query.coordinator_id) q.coordinator_id = String(req.query.coordinator_id);
    if (req.query.type) q.type = String(req.query.type);
    if (req.query.from || req.query.to) q.at = { ...(req.query.from ? { $gte: new Date(req.query.from) } : {}), ...(req.query.to ? { $lte: new Date(req.query.to) } : {}) };
    const { page, limit, skip } = pageArgs(req.query);
    const [total, rows] = await Promise.all([BoothActivity.countDocuments(q), BoothActivity.find(q).select('-_id').sort({ at: -1 }).skip(skip).limit(limit).lean()]);
    return ok(res, { total, page, limit, activity: rows });
});

/* ════════════════════ READ-EVERYTHING (/data/*) ═════════════════════
 * For a supervisor booth-app account (read-only, every seat) or a Saga
 * superadmin web token. Exposes every constituency, every booth and every
 * voter Saga holds, joined with what coordinators have collected.
 */
const READER_ROLES = new Set(['superadmin', 'super_admin']);
const protectReader = async (req, res, next) => {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return fail(res, 401, 'Not authorized, no token');
    let d;
    try { d = jwt.verify(h.slice(7), getJwtSecret()); } catch (e) { return fail(res, 401, 'Not authorized, token invalid or expired'); }
    if (d.typ === 'booth_coordinator') {
        const c = await BoothCoordinator.findOne({ id: d.bc_id, is_active: true }).lean();
        if (!c) return fail(res, 401, 'Account not found or deactivated');
        if (c.role !== 'supervisor') return fail(res, 403, 'Read-all access needs a supervisor account');
        req.reader = { kind: 'supervisor', id: c.id, name: c.name };
        setVerticals([c.vertical || 'cg']);
        return next();
    }
    if (d.user_id) {
        const User = require('../models/User');
        const u = await User.findOne({ id: d.user_id }).lean();
        if (!u || !READER_ROLES.has(String(u.role))) return fail(res, 403, 'Read-all access needs a Saga superadmin or a supervisor account');
        req.user = u; req.reader = { kind: 'saga_admin', id: u.id, name: u.name || u.email };
        setVerticals(require('../config/verticals').verticalsForUser(u));
        return next();
    }
    return fail(res, 401, 'Not authorized');
};

/** Field-app routes are for coordinators/volunteers; a supervisor reads via /data/*. */
const blockSupervisor = (req, res, next) => (req.bc && req.bc.role === 'supervisor'
    ? fail(res, 403, 'Supervisor accounts are read-only: use the /data endpoints')
    : next());

const seatOrFail = async (res, name) => {
    const imp = await findCommittedImport(decodeURIComponent(String(name || '')));
    if (!imp) { fail(res, 404, `No voter roll in Saga for "${name}"`); return null; }
    return imp;
};

/** Voters of a seat (optionally one booth), paged, joined with collected status. */
const readVoters = async (imp, part, query) => {
    const { page, limit, skip } = (() => {
        const p = Math.max(1, parseInt(query.page, 10) || 1);
        const l = Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 100));
        return { page: p, limit: l, skip: (p - 1) * l };
    })();
    const base = { constituency_key: imp.constituency_key, import_id: imp._id, ...(part ? { part } : {}) };
    const filter = { ...base };
    const q = String(query.q || '').trim().toLowerCase();
    if (q) {
        const rx = new RegExp(escapeRx(q));
        filter.$or = [{ name_lc: rx }, { relation_lc: rx }, { house_no_lc: rx }, { voter_id: new RegExp(escapeRx(q), 'i') }];
    }
    const g = String(query.gender || '').toLowerCase();
    if (g) filter.gender = { male: 'Male', female: 'Female', third: 'Third' }[g] || { $in: ['Other', 'Unknown'] };
    const amin = parseInt(query.age_min, 10); const amax = parseInt(query.age_max, 10);
    if (Number.isFinite(amin) || Number.isFinite(amax)) filter.age = { ...(Number.isFinite(amin) ? { $gte: amin } : {}), ...(Number.isFinite(amax) ? { $lte: amax } : {}) };
    const status = String(query.status || 'all').toLowerCase();
    if (!STATUS_FILTERS.has(status)) return { error: `status must be one of ${[...STATUS_FILTERS].join(', ')}` };
    if (status !== 'all') {
        const sq = { ...base };
        if (INTENTIONS.includes(status)) sq.intention = status;
        else if (status === 'pending' || status === 'not_visited') sq[status === 'pending' ? 'intention' : 'visited'] = status === 'pending' ? { $ne: null } : true;
        else if (status === 'visited') sq.visited = true;
        const ids = (await BoothVoterStatus.find(sq).select('voter_ref').lean()).map((s) => new mongoose.Types.ObjectId(s.voter_ref));
        filter._id = (status === 'pending' || status === 'not_visited') ? { $nin: ids } : { $in: ids };
    }
    const [total, rows] = await Promise.all([
        BoothVoter.countDocuments(filter),
        BoothVoter.find(filter).select('_id part sl voter_id name relation house_no age gender').sort({ part: 1, sl: 1 }).skip(skip).limit(limit).lean(),
    ]);
    const sts = await BoothVoterStatus.find({ voter_ref: { $in: rows.map((r) => String(r._id)) } }).lean();
    const stBy = new Map(sts.map((s) => [s.voter_ref, s]));
    return { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), voters: rows.map((v) => voterOut(v, stBy.get(String(v._id)))) };
};

const dataConstituencies = wrap(async (req, res) => {
    const { getAllVoterProfiles } = require('../services/voterProfileService');
    const imps = await BoothRollImport.find({ status: 'committed' }).select('constituency constituency_key ac_number roll_year booths_total voters_total committed_at').lean();
    const byAc = new Map(imps.map((i) => [i.ac_number, i]));
    const byKey = new Map(imps.map((i) => [normalizeConstituencyKey(i.constituency), i]));
    const used = new Set();
    const rows = getAllVoterProfiles().map((p) => {
        const imp = byAc.get(p.ac_number) || byKey.get(normalizeConstituencyKey(p.constituency)) || null;
        if (imp) used.add(String(imp._id));
        return {
            ac_number: p.ac_number, constituency: p.constituency, district: p.district, lok_sabha: p.lok_sabha,
            reserved_category: p.reserved_category || null, mla: p.mla?.name || null, party: p.mla?.party || null,
            has_voter_data: !!imp,
            voter_roll: imp ? { roll_name: imp.constituency, roll_year: imp.roll_year, booths: imp.booths_total, voters: imp.voters_total, uploaded_at: imp.committed_at } : null,
        };
    });
    // A roll whose seat is not in the profile index still has to be reachable.
    for (const i of imps) if (!used.has(String(i._id))) rows.push({ ac_number: i.ac_number, constituency: i.constituency, has_voter_data: true, voter_roll: { roll_name: i.constituency, roll_year: i.roll_year, booths: i.booths_total, voters: i.voters_total, uploaded_at: i.committed_at } });
    const only = String(req.query.with_voter_data || '') === 'true';
    const list = rows.filter((r) => !only || r.has_voter_data).sort((a, b) => (a.ac_number || 999) - (b.ac_number || 999));
    return ok(res, {
        total: list.length, with_voter_data: rows.filter((r) => r.has_voter_data).length,
        voters_total: imps.reduce((s, i) => s + (i.voters_total || 0), 0), constituencies: list,
    });
});

const dataConstituency = wrap(async (req, res) => {
    const { getVoterProfileByConstituency } = require('../services/voterProfileService');
    const name = decodeURIComponent(req.params.constituency);
    const imp = await findCommittedImport(name);
    const profile = getVoterProfileByConstituency(name) || null;
    if (!imp && !profile) return fail(res, 404, `Unknown constituency "${name}"`);
    return ok(res, {
        constituency: profile?.constituency || imp?.constituency, profile,
        voter_roll: imp ? { roll_name: imp.constituency, constituency_key: imp.constituency_key, roll_year: imp.roll_year, booths: imp.booths_total, voters: imp.voters_total, uploaded_at: imp.committed_at } : null,
    });
});

const dataBooths = wrap(async (req, res) => {
    const imp = await seatOrFail(res, req.params.constituency); if (!imp) return;
    const base = { constituency_key: imp.constituency_key, import_id: imp._id };
    const [booths, st] = await Promise.all([
        Booth.find(base).select('-_id part locality polling_station electors_male electors_female electors_third_gender electors_unclassified electors_total voter_count metrics').sort({ part: 1 }).lean(),
        BoothVoterStatus.aggregate([{ $match: base }, { $group: {
            _id: '$part', support: { $sum: { $cond: [{ $eq: ['$intention', 'support'] }, 1, 0] } }, opposed: { $sum: { $cond: [{ $eq: ['$intention', 'opposed'] }, 1, 0] } },
            undecided: { $sum: { $cond: [{ $eq: ['$intention', 'undecided'] }, 1, 0] } }, not_available: { $sum: { $cond: [{ $eq: ['$intention', 'not_available'] }, 1, 0] } },
            visited: { $sum: { $cond: ['$visited', 1, 0] } } } }]),
    ]);
    const sBy = new Map(st.map((s) => [s._id, s]));
    return ok(res, {
        constituency: imp.constituency, roll_year: imp.roll_year, total: booths.length,
        booths: booths.map((b) => {
            const s = sBy.get(b.part) || {};
            const marked = (s.support || 0) + (s.opposed || 0) + (s.undecided || 0) + (s.not_available || 0);
            return {
                part: b.part, polling_station: b.polling_station, locality: b.locality, total_voters: b.voter_count || 0,
                electors: { male: b.electors_male, female: b.electors_female, third_gender: b.electors_third_gender, total: b.electors_total },
                demographics: b.metrics ? { households: b.metrics.households, avg_per_household: b.metrics.avgPerHousehold, age_bands: b.metrics.age, avg_age: b.metrics.avgAge, gender_ratio: b.metrics.genderRatio } : null,
                canvass: { support: s.support || 0, opposed: s.opposed || 0, undecided: s.undecided || 0, not_available: s.not_available || 0, pending: Math.max(0, (b.voter_count || 0) - marked), visited: s.visited || 0 },
            };
        }),
    });
});

const dataBoothVoters = wrap(async (req, res) => {
    const imp = await seatOrFail(res, req.params.constituency); if (!imp) return;
    const part = Number(req.params.part);
    if (!Number.isInteger(part) || part < 1) return fail(res, 400, 'Invalid booth number');
    const booth = await Booth.findOne({ constituency_key: imp.constituency_key, import_id: imp._id, part }).select('-_id part polling_station locality voter_count').lean();
    if (!booth) return fail(res, 404, `Booth ${part} not found in the ${imp.constituency} roll`);
    const r = await readVoters(imp, part, req.query);
    if (r.error) return fail(res, 400, r.error);
    return ok(res, { constituency: imp.constituency, booth, ...r });
});

const dataSeatVoters = wrap(async (req, res) => {
    const imp = await seatOrFail(res, req.params.constituency); if (!imp) return;
    const r = await readVoters(imp, null, req.query);
    if (r.error) return fail(res, 400, r.error);
    return ok(res, { constituency: imp.constituency, roll_year: imp.roll_year, ...r });
});

const dataVoter = wrap(async (req, res) => {
    const ref = String(req.params.voterRef || '');
    if (!isObjectId(ref)) return fail(res, 400, 'Invalid voter_ref');
    const v = await BoothVoter.findById(ref).lean();
    if (!v) return fail(res, 404, 'Voter not found');
    const imp = await BoothRollImport.findById(v.import_id).select('constituency roll_year status').lean();
    const booth = await Booth.findOne({ constituency_key: v.constituency_key, import_id: v.import_id, part: v.part }).select('-_id part polling_station locality').lean();
    const reliable = realHouse(v.house_no);
    const household = reliable ? await BoothVoter.find({ constituency_key: v.constituency_key, import_id: v.import_id, part: v.part, house_no_lc: v.house_no_lc, _id: { $ne: v._id } })
        .select('_id part sl voter_id name relation house_no age gender').sort({ sl: 1 }).limit(40).lean() : [];
    const sts = await BoothVoterStatus.find({ voter_ref: { $in: [ref, ...household.map((x) => String(x._id))] } }).lean();
    const stBy = new Map(sts.map((s) => [s.voter_ref, s])); const st = stBy.get(ref);
    return ok(res, {
        constituency: imp?.constituency || null, roll_year: imp?.roll_year || null, booth,
        voter: voterOut(v, st),
        history: st ? (st.history || []).slice().reverse().map((x) => ({ intention: x.intention, phone: x.phone, visited: x.visited, notes: x.notes, at: x.at, by: x.by?.name })) : [],
        household: { reliable, house_no: v.house_no || null, members: household.map((x) => voterOut(x, stBy.get(String(x._id)))) },
    });
});

/** Whole seat (or one booth) as a download: CSV (default) or NDJSON. Streams — a seat is ~200k rows. */
const dataExport = wrap(async (req, res) => {
    const imp = await seatOrFail(res, req.params.constituency); if (!imp) return;
    const part = req.query.part ? Number(req.query.part) : null;
    const format = String(req.query.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const base = { constituency_key: imp.constituency_key, import_id: imp._id, ...(part ? { part } : {}) };
    const [booths, sts] = await Promise.all([
        Booth.find({ constituency_key: imp.constituency_key, import_id: imp._id }).select('-_id part polling_station').lean(),
        BoothVoterStatus.find(base).select('voter_ref intention phone visited visited_at notes').lean(),
    ]);
    const ps = new Map(booths.map((b) => [b.part, b.polling_station]));
    const stBy = new Map(sts.map((s) => [s.voter_ref, s]));
    const fname = `${imp.constituency_key}${part ? `_booth${part}` : ''}_voters_${imp.roll_year}.${format === 'csv' ? 'csv' : 'ndjson'}`;
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    const cols = ['voter_ref', 'constituency', 'part', 'polling_station', 'sl', 'voter_id', 'name', 'relation', 'house_no', 'age', 'gender', 'intention', 'phone', 'visited', 'visited_at', 'notes'];
    const csv = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    if (format === 'csv') res.write('﻿' + cols.join(',') + '\n');
    const cursor = BoothVoter.find(base).select('_id part sl voter_id name relation house_no age gender').sort({ part: 1, sl: 1 }).lean().cursor({ batchSize: 2000 });
    for await (const v of cursor) {
        const s = stBy.get(String(v._id)) || {};
        const row = { voter_ref: String(v._id), constituency: imp.constituency, part: v.part, polling_station: ps.get(v.part) || '', sl: v.sl, voter_id: v.voter_id || '', name: v.name, relation: v.relation || '', house_no: v.house_no || '', age: v.age ?? '', gender: v.gender, intention: s.intention || '', phone: s.phone || '', visited: s.visited ? 'yes' : '', visited_at: s.visited_at ? new Date(s.visited_at).toISOString() : '', notes: s.notes || '' };
        const line = format === 'csv' ? cols.map((c) => csv(row[c])).join(',') + '\n' : JSON.stringify(row) + '\n';
        if (!res.write(line)) await new Promise((r) => res.once('drain', r));
    }
    res.end();
});

module.exports = {
    protectReader, blockSupervisor,
    dataConstituencies, dataConstituency, dataBooths, dataBoothVoters, dataSeatVoters, dataVoter, dataExport,
    protectCoordinator,
    login, me, changePassword, myBooths, boothDashboard, boothVoters, voterDetail, updateVoterStatus, bulkVoterStatus,
    households, addVoter, listAdditions, mySurveys, submitSurvey, logActivity, myActivity, boothReport, seatIssues,
    adminSeats, createCoordinator, listCoordinators, updateCoordinator, deactivateCoordinator,
    createSurvey, listSurveys, updateSurvey, surveyResponses, adminProgress, adminAdditions, adminActivity,
};
