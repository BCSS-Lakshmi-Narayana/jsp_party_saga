const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const eventKeywordSchema = new mongoose.Schema(
  {
    keyword: { type: String, required: true },
    language: {
      type: String,
      // te: Telugu (Andhra Pradesh posts).
      enum: ['en', 'kn', 'hi', 'hne', 'te', 'all'],
      default: 'all'
    }
  },
  { _id: false }
);

const eventSchema = new mongoose.Schema({
  id: {
    type: String,
    default: uuidv4,
    unique: true
  },
  name: {
    type: String,
    required: true
  },
  description: {
    type: String,
    default: ''
  },
  start_date: {
    type: Date,
    required: false,
    default: null
  },
  end_date: {
    type: Date,
    required: false,
    default: null
  },
  location: {
    type: String,
    default: ''
  },
  keywords: {
    type: [eventKeywordSchema],
    default: []
  },
  platforms: {
    type: [String],
    enum: ['youtube', 'x', 'instagram', 'facebook'],
    default: ['youtube', 'x']
  },

  // Event-specific overrides
  high_risk_threshold: { type: Number },
  medium_risk_threshold: { type: Number },
  polling_interval_minutes: { type: Number },

  status: {
    type: String,
    enum: ['planned', 'active', 'archived', 'paused'],
    default: 'paused'
  },
  auto_archive: {
    type: Boolean,
    default: false
  },

  last_polled_at: {
    type: Date
  },

  created_by: {
    type: String,
    default: 'system'
  },
  // Track auto-created events from Master Calendar
  origin: {
    type: String,
    enum: ['manual', 'master_calendar'],
    default: 'manual'
  },
  origin_calendar_id: {
    type: String,
    default: null
  },
  origin_year: {
    type: Number,
    default: null
  },
  created_at: {
    type: Date,
    default: Date.now
  },
  updated_at: {
    type: Date,
    default: Date.now
  },
  archived_at: {
    type: Date
  },
  /** Reading of the event written after a hand review; used by its Narrative Brief (eventNarrativeService). */
  narrative: { type: mongoose.Schema.Types.Mixed, default: undefined },
  report_pdf_url: {
    type: String,
    default: null
  },

  /**
   * Where the posts and comments this event collects are stored. null = the
   * event's own vertical (every client event so far). 'ext' for an incident
   * that is not about the client, so its content never reaches the client's
   * feeds or analytics — see config/verticals.js.
   */
  data_vertical: {
    type: String,
    default: null
  },

  /**
   * Collection settings (eventMonitorService). Events only collect posts: there
   * is no analysis of them. (The path is still "analysis" so stored events load.)
   */
  analysis: {
    // All-words rules, e.g. "rukmini scam": a post is kept when every word appears, in any order; each is also searched on X.
    match_all: { type: [String], default: [] },
    // X posts the event started from (tweet ids): all their replies and quote tweets are collected.
    x_threads: { type: [String], default: [] }
  }
});

eventSchema.virtual('is_active_now').get(function () {
  const now = new Date();
  if (this.status === 'archived' || this.status === 'paused') return false;
  return now >= this.start_date && now <= this.end_date;
});

eventSchema.set('toJSON', { virtuals: true });

eventSchema.index({ start_date: 1, end_date: 1 });
eventSchema.index({ origin: 1, origin_calendar_id: 1, origin_year: 1 });

eventSchema.pre('save', function (next) {
  this.updated_at = new Date();
  next();
});
// Two clients share this database. Reads are filtered to the logged-in
// user's vertical and new rows inherit it. See utils/verticalScope.js.
eventSchema.plugin(require('../utils/verticalScope').verticalScopePlugin);


module.exports = mongoose.model('Event', eventSchema);
