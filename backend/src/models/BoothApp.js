/**
 * BoothApp models — the Booth Coordinator mobile app (iOS / Android).
 * ─────────────────────────────────────────────────────────────────────
 * The app READS the voter roll Saga already holds (booths / booth_voters,
 * from the ECI roll uploads) and WRITES BACK what the coordinator collects
 * in the field. Everything collected lives in these collections, never in
 * the roll itself: the roll is re-imported every revision and must stay a
 * clean copy of the ECI export.
 *
 *   booth_coordinators       who may log in, and which seat / booths they own
 *   booth_voter_status       one row per voter the coordinator has touched:
 *                            voting intention, phone, visit, notes (+ history)
 *   booth_voter_additions    people missing from the roll, added in the field
 *   booth_surveys            survey forms defined in Saga
 *   booth_survey_responses   answers submitted from the app
 *   booth_activity           attendance (check-in / check-out) and field activity
 *
 * A voter is addressed by `voter_ref` = the booth_voters row _id. voter_id
 * (EPIC) is NOT unique in real ECI rolls, so it cannot be the key; it is
 * still stored alongside (with part + sl) so a status survives a re-import.
 *
 * Writes from the app carry an optional `client_ref` (a UUID the phone
 * generates). A retried sync with the same client_ref is accepted once — the
 * unique sparse index makes offline replays safe.
 */
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const INTENTIONS = ['support', 'opposed', 'undecided', 'not_available'];
const ACTIVITY_TYPES = ['check_in', 'check_out', 'door_to_door', 'meeting', 'rally', 'call', 'note', 'other'];
const QUESTION_TYPES = ['text', 'number', 'single_choice', 'multi_choice', 'yes_no', 'rating', 'date'];

const who = { id: String, name: String, mobile: String, _id: false };
const geo = { lat: Number, lng: Number, accuracy: Number, _id: false };

/* ── coordinators ─────────────────────────────────────────────────── */
const coordinatorSchema = new mongoose.Schema({
    id: { type: String, default: uuidv4, unique: true },
    name: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, unique: true, trim: true },
    password: { type: String, required: true, select: false },
    // 'coordinator' owns booths; 'volunteer' works under one (same data access);
    // 'supervisor' is READ-ONLY across every seat (the /data/* endpoints) and
    // has constituency 'ALL' / key '*' — it cannot use the field-app routes.
    role: { type: String, enum: ['coordinator', 'volunteer', 'supervisor'], default: 'coordinator' },
    constituency: { type: String, required: true, trim: true },
    constituency_key: { type: String, required: true, index: true },
    parts: { type: [Number], default: [] },
    is_active: { type: Boolean, default: true },
    created_by: who,
    last_login_at: Date,
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_coordinators', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, versionKey: false });

/* ── voter status (the canvass result) ────────────────────────────── */
const statusSchema = new mongoose.Schema({
    voter_ref: { type: String, required: true, unique: true },
    constituency_key: { type: String, required: true },
    import_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    part: { type: Number, required: true },
    sl: Number,
    voter_id: String,
    intention: { type: String, enum: [...INTENTIONS, null], default: null },
    phone: { type: String, default: null, trim: true },
    visited: { type: Boolean, default: false },
    visited_at: Date,
    notes: { type: String, default: '' },
    // Open-ended extra fields the campaign may add later (community, scheme
    // beneficiary, migrated, ...) without a schema change.
    extra: { type: mongoose.Schema.Types.Mixed, default: {} },
    updated_by: who,
    history: [{
        intention: String, phone: String, visited: Boolean, notes: String,
        at: { type: Date, default: Date.now }, by: who, _id: false,
    }],
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_voter_status', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, versionKey: false });
statusSchema.index({ constituency_key: 1, part: 1, intention: 1 });

/* ── voters added in the field ────────────────────────────────────── */
const additionSchema = new mongoose.Schema({
    id: { type: String, default: uuidv4, unique: true },
    client_ref: { type: String, unique: true, sparse: true },
    constituency_key: { type: String, required: true },
    part: { type: Number, required: true },
    name: { type: String, required: true, trim: true },
    relation: String, house_no: String, age: Number,
    gender: { type: String, default: 'Unknown' },
    voter_id: String, phone: String,
    intention: { type: String, enum: [...INTENTIONS, null], default: null },
    notes: String,
    // pending = not yet on the ECI roll; matched = found in a later roll revision.
    review_status: { type: String, enum: ['pending', 'matched', 'rejected'], default: 'pending' },
    added_by: who,
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_voter_additions', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, versionKey: false });
additionSchema.index({ constituency_key: 1, part: 1 });

/* ── surveys ──────────────────────────────────────────────────────── */
const surveySchema = new mongoose.Schema({
    id: { type: String, default: uuidv4, unique: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // Empty constituency_keys ⇒ every seat; empty parts ⇒ every booth of those seats.
    constituency_keys: { type: [String], default: [] },
    parts: { type: [Number], default: [] },
    // Per-voter surveys are filled for one voter (voter_ref required);
    // booth surveys are filled once per booth / visit.
    target: { type: String, enum: ['voter', 'booth'], default: 'voter' },
    questions: [{
        id: { type: String, required: true },
        type: { type: String, enum: QUESTION_TYPES, required: true },
        label: { type: String, required: true },
        label_kn: String,
        options: { type: [String], default: [] },
        required: { type: Boolean, default: false },
        _id: false,
    }],
    is_active: { type: Boolean, default: true },
    starts_at: Date, ends_at: Date,
    created_by: who,
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_surveys', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, versionKey: false });

const responseSchema = new mongoose.Schema({
    id: { type: String, default: uuidv4, unique: true },
    client_ref: { type: String, unique: true, sparse: true },
    survey_id: { type: String, required: true, index: true },
    constituency_key: { type: String, required: true },
    part: { type: Number, required: true },
    voter_ref: { type: String, default: null },
    answers: { type: mongoose.Schema.Types.Mixed, required: true },
    location: geo,
    submitted_at: { type: Date, default: Date.now },
    submitted_by: who,
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_survey_responses', timestamps: { createdAt: 'created_at', updatedAt: false }, versionKey: false });
responseSchema.index({ constituency_key: 1, part: 1, survey_id: 1 });

/* ── attendance + activity ────────────────────────────────────────── */
const activitySchema = new mongoose.Schema({
    id: { type: String, default: uuidv4, unique: true },
    client_ref: { type: String, unique: true, sparse: true },
    coordinator_id: { type: String, required: true, index: true },
    constituency_key: { type: String, required: true },
    part: { type: Number, default: null },
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    note: { type: String, default: '' },
    count: { type: Number, default: null },      // e.g. houses covered in a door-to-door round
    location: geo,
    at: { type: Date, default: Date.now },
    by: who,
    vertical: { type: String, default: 'cg' },
}, { collection: 'booth_activity', timestamps: { createdAt: 'created_at', updatedAt: false }, versionKey: false });
activitySchema.index({ constituency_key: 1, part: 1, at: -1 });

module.exports = {
    INTENTIONS, ACTIVITY_TYPES, QUESTION_TYPES,
    BoothCoordinator: mongoose.models.BoothCoordinator || mongoose.model('BoothCoordinator', coordinatorSchema),
    BoothVoterStatus: mongoose.models.BoothVoterStatus || mongoose.model('BoothVoterStatus', statusSchema),
    BoothVoterAddition: mongoose.models.BoothVoterAddition || mongoose.model('BoothVoterAddition', additionSchema),
    BoothSurvey: mongoose.models.BoothSurvey || mongoose.model('BoothSurvey', surveySchema),
    BoothSurveyResponse: mongoose.models.BoothSurveyResponse || mongoose.model('BoothSurveyResponse', responseSchema),
    BoothActivity: mongoose.models.BoothActivity || mongoose.model('BoothActivity', activitySchema),
};
