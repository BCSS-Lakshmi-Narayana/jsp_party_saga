const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const commentSchema = new mongoose.Schema({
    id: {
        type: String,
        default: uuidv4,
        unique: true
    },
    content_id: {
        type: String,
        required: true,
        ref: 'Content'
    },
    video_id: { // Direct reference for easier querying
        type: String,
        required: true
    },
    comment_id: { // YouTube Comment ID
        type: String,
        required: true,
        unique: true
    },
    author_channel_id: {
        type: String,
        required: true
    },
    author_display_name: {
        type: String,
        required: true
    },
    author_profile_image: {
        type: String
    },
    text: {
        type: String,
        required: true
    },
    like_count: {
        type: Number,
        default: 0
    },
    published_at: {
        type: Date,
        required: true
    },
    updated_at: {
        type: Date
    },

    // Intelligence
    sentiment: {
        type: String,
        enum: ['positive', 'neutral', 'negative'],
        default: 'neutral'
    },
    threat_score: {
        type: Number,
        default: 0
    },
    is_threat: {
        type: Boolean,
        default: false
    },

    // Verdict of an event reply, in the shape of Grievance.analysis (eventAnalysisService).
    analysis: { type: mongoose.Schema.Types.Mixed, default: undefined },
    /** { [event id]: what the reply is about }, as on Content. */
    event_subjects: { type: mongoose.Schema.Types.Mixed, default: undefined },
    analysis_status: { type: String, enum: ['pending', 'complete', 'failed'], default: undefined },
    analysis_attempts: { type: Number, default: 0 },
    analysis_error: { type: String, default: null },
    analysis_last_attempt_at: { type: Date, default: null },

    // Structure
    parent_id: { // If reply, ID of parent comment
        type: String,
        default: null
    },

    created_at: {
        type: Date,
        default: Date.now
    }
});

commentSchema.index({ video_id: 1, published_at: -1 });
commentSchema.index({ content_id: 1 });

// Two clients share this database. Every read made for a logged-in user is
// filtered to their vertical; `cg` is the default — the key name is legacy (cloned codebase) and here
// means this deployment's own Andhra Pradesh (JSP) client. See utils/verticalScope.js.
commentSchema.plugin(require('../utils/verticalScope').verticalScopePlugin);

module.exports = mongoose.model('Comment', commentSchema);
