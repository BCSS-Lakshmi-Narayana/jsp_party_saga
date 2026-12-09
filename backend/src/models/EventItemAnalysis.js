/**
 * EventItemAnalysis — what one post or comment collected by an incident event
 * says about the event's subject (eventIncidentAnalysisService).
 *
 * One row per (event, item). Kept apart from Analysis, which holds the client's
 * political verdict on a post, because an incident event asks a different
 * question: how does this item treat the SUBJECT (e.g. the Mahesh Babu
 * Foundation), not how does it treat the client.
 *
 * Stored in the event's data vertical ('ext' for an incident that is not about
 * the client), so it never reaches a client's dashboards.
 */
const mongoose = require('mongoose');

const eventItemAnalysisSchema = new mongoose.Schema({
    event_id: { type: String, required: true },
    item_type: { type: String, enum: ['post', 'comment'], required: true },
    item_id: { type: String, required: true },      // Content.id or Comment.comment_id
    content_id: { type: String, default: null },    // the post (for a comment: its parent post)
    platform: { type: String, default: null },
    published_at: { type: Date, default: null },

    /** false: the item is not really about the subject (a different "MB Foundation", a passing mention). */
    about: { type: Boolean, default: false },
    /** Towards the subject. */
    sentiment: { type: String, enum: ['negative', 'neutral', 'supportive'], default: 'neutral' },
    /** For a negative item: which kind of allegation or criticism (Event.analysis.categories). */
    category: { type: String, default: null },
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'low' },
    /** The words in the item that show the sentiment, checked to be in the item. */
    evidence: { type: String, default: null },
    summary: { type: String, default: '' },          // one line, in English
    language: { type: String, default: null },

    model: { type: String, default: null },
    analyzed_at: { type: Date, default: Date.now },
    error: { type: String, default: null },
});

eventItemAnalysisSchema.index({ event_id: 1, item_type: 1, item_id: 1 }, { unique: true });
eventItemAnalysisSchema.index({ event_id: 1, sentiment: 1, published_at: -1 });

// The vertical is set explicitly from the event's data vertical; see config/verticals.js.
eventItemAnalysisSchema.plugin(require('../utils/verticalScope').verticalScopePlugin);

module.exports = mongoose.model('EventItemAnalysis', eventItemAnalysisSchema);
