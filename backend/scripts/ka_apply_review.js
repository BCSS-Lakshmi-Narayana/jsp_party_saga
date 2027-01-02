#!/usr/bin/env node
/**
 * ka_apply_review.js — write human-reviewed verdicts through the NORMAL pipeline.
 * ─────────────────────────────────────────────────────────────────────
 * Each labelled post is re-run through the exact code the scheduler uses
 * (monitorService.performFullAnalysis + upsertAlertForContent for profile
 * posts; grievanceService.analyzeGrievanceContent for mentions/keywords)
 * inside llmProvider.withManualReview(), so the two model calls return the
 * reviewer's reading instead of a model's. Stage 2 entity scan, the Stage 4
 * stance engine, quality gates, alerts, grievance fields and campaign topics
 * are all computed by the usual code — a reviewed record carries the same
 * fields, in the same shape, as a model-analysed one.
 *
 *   node scripts/ka_apply_review.js --file scripts/ka_reviews/labels_01.json           # validate only
 *   node scripts/ka_apply_review.js --file scripts/ka_reviews/labels_01.json --apply   # write
 *
 * Labels file: an array of
 *   { kind: 'content'|'grievance', id,
 *     tgt:   sentiment target as written in the post (person/party/government) or null,
 *     tone:  'positive'|'negative'|'neutral'   — tone AT tgt,
 *     gen:   'positive'|'negative'|'neutral'   — mood of the whole post,
 *     emo:   anger|joy|fear|sadness|frustration|hope|pride|sarcasm|concern|neutral,
 *     why:   one-line reading of the post,
 *     topic: campaign topic (campaignTaxonomy.CAMPAIGN_TOPICS),
 *     gt:    grievance type (ALLOWED GRIEVANCE TOPICS),
 *     st:    expected client stance — 'pro'|'anti'|'neutral'|'unrelated' (checked against the engine),
 *     // optional
 *     t: English translation (required for Telugu/Hindi text), praised: [], criticised: [],
 *     cat: moderation category (default Normal), risk: low|medium|high (default low),
 *     dept: department (default General Administration) }
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Content = require('../src/models/Content');
const Grievance = require('../src/models/Grievance');
const Source = require('../src/models/Source');
const NewsArticle = require('../src/models/NewsArticle');
const { analyzeArticle, textForArticle } = require('../src/services/rssAnalysisService');
// kind 'article' = an RSS/news article (newsarticles, keyed by _id).
// kind 'comment' = a reply under an event post.
const findDoc = (L) => (L.kind === 'comment' ? Comment.findOne({ id: L.id }).lean() : L.kind === 'content' ? Content.findOne({ id: L.id }).lean() : L.kind === 'article' ? NewsArticle.findById(L.id).lean() : Grievance.findOne({ id: L.id }).lean());
const textOf = (L, doc) => (L.kind === 'comment' ? doc.text || '' : L.kind === 'content' ? `${doc.text || ''} ${doc.scraped_content || ''}` : L.kind === 'article' ? textForArticle(doc) : (doc.content && (doc.content.full_text || doc.content.text)) || '');
const Keyword = require('../src/models/Keyword');
const Comment = require('../src/models/Comment');
const { analyzeReply } = require('../src/services/eventAnalysisService');
const Settings = require('../src/models/Settings');
const { withManualReview } = require('../src/services/llmProvider');
const { performFullAnalysis, upsertAlertForContent } = require('../src/services/monitorService');
const { checkVelocity } = require('../src/services/velocityAlertService');
const { analyzeGrievanceContent, extractAndSaveLocation } = require('../src/services/grievanceService');
const { CAMPAIGN_TOPICS } = require('../src/services/campaignTaxonomy');
const { findAliasMatches, POLITICAL_ENTITIES } = require('../src/config/politicalEntities');

const TONES = ['positive', 'negative', 'neutral'];
const EMOTIONS = ['anger', 'joy', 'fear', 'sadness', 'frustration', 'hope', 'pride', 'sarcasm', 'concern', 'neutral'];
const GRIEVANCE_TYPES = ['Political Criticism', 'Hate Speech', 'Public Complaint', 'Corruption Complaint', 'Government Praise',
    'Traffic Complaint', 'Public Nuisance', 'Road & Infrastructure', 'Law & Order', 'Normal'];
const DEPARTMENTS = ['Roads & Buildings', 'Municipal & Sanitation', 'Water Supply', 'Electricity', 'Health & Medical', 'Education',
    'Police & Law Order', 'Revenue', 'Agriculture', 'Welfare & Pensions', 'Employment & Skill Development', 'Transport & RTA',
    'Forest & Environment', 'General Administration'];
const CATEGORIES = ['Communal_Violence', 'Hate_Speech', 'Hate_Speech_Threat', 'Hate_Speech_Threat_Extremist', 'Harassment', 'Abusive',
    'Sexual_Harassment', 'Sexual_Violence', 'Sexual', 'threat', 'threat_incitement', 'Misinformation', 'Communal_Content', 'Normal'];
const RISK_SCORE = { low: 20, medium: 55, high: 82 };
const STANCE_OK = {
    pro: ['pro_target', 'pro_target_indirect'], anti: ['anti_target', 'anti_target_indirect'],
    neutral: ['neutral'], unrelated: ['unrelated'],
};

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const APPLY = process.argv.includes('--apply');

/** Which camp a written target resolves to, for the categorisation prompt's target_party. */
const targetParty = (tgt) => {
    if (!tgt) return 'NEUTRAL';
    const m = findAliasMatches(tgt)[0];
    const a = m && POLITICAL_ENTITIES[m.entityKeys[0]] && POLITICAL_ENTITIES[m.entityKeys[0]].alignment;
    return a === 'ally' ? 'OUR_GROUP' : a === 'opposition' ? 'OPPOSITION' : 'NEUTRAL';
};

const langOf = (text) => (/[ఀ-౿]/.test(text) ? 'Telugu' : /[ಀ-೿]/.test(text) ? 'Kannada' : /[ऀ-ॿ]/.test(text) ? 'Hindi' : 'English');

/** Expand a compact label into the two answers the pipeline's model calls expect. */
const buildAnswer = (L, text) => {
    const risk = L.risk || 'low';
    const praised = L.praised || (L.tgt && L.tone === 'positive' ? [L.tgt] : []);
    const criticised = L.criticised || (L.tgt && L.tone === 'negative' ? [L.tgt] : []);
    return {
        categorize: {
            category: L.cat || 'Normal',
            reasoning: L.why,
            grievance_type: L.gt,
            grievance_reasoning: L.why,
            campaign_topic: L.topic,
            sentiment: L.gen,
            tone: L.gen,
            target_party: targetParty(L.tgt),
            risk_level: risk,
            risk_score: RISK_SCORE[risk],
            severity: risk,
            concerned_department: L.dept || 'General Administration',
        },
        political: {
            english_translation: L.t || text,
            candidate_actors: L.tgt ? [{ text: L.tgt, span: L.tgt }] : [],
            candidate_subjects: [],
            praised: praised.map((x) => ({ text: x })),
            criticised: criticised.map((x) => ({ text: x })),
            sentiment_target: L.tgt ? { text: L.tgt, span: L.tgt } : null,
            reasoning: L.why,
            target_tone: L.tgt ? L.tone : 'neutral',
            generic_sentiment: L.gen,
            emotion: L.emo,
            language_detected: langOf(text),
            confidence: 0.95,
        },
    };
};

const validate = (L) => {
    const e = [];
    if (!['content', 'comment', 'grievance', 'article'].includes(L.kind)) e.push('kind');
    if (!L.id) e.push('id');
    if (!TONES.includes(L.tone)) e.push(`tone=${L.tone}`);
    if (!TONES.includes(L.gen)) e.push(`gen=${L.gen}`);
    if (!EMOTIONS.includes(L.emo)) e.push(`emo=${L.emo}`);
    if (!CAMPAIGN_TOPICS.includes(L.topic)) e.push(`topic=${L.topic}`);
    if (!GRIEVANCE_TYPES.includes(L.gt)) e.push(`gt=${L.gt}`);
    if (!STANCE_OK[L.st]) e.push(`st=${L.st}`);
    if (L.cat && !CATEGORIES.includes(L.cat)) e.push(`cat=${L.cat}`);
    if (L.risk && !RISK_SCORE[L.risk]) e.push(`risk=${L.risk}`);
    if (L.dept && !DEPARTMENTS.includes(L.dept)) e.push(`dept=${L.dept}`);
    if (!L.why || String(L.why).length < 8) e.push('why');
    if (L.tgt && L.tone === 'neutral' && L.st !== 'neutral' && L.st !== 'unrelated') e.push('neutral tone but non-neutral stance');
    return e;
};

const markReviewed = (col, id, file) => mongoose.connection.db.collection(col).updateOne(
    { id }, { $set: { manual_review: { reviewer: 'claude-manual-review', reviewed_at: new Date(), labels_file: path.basename(file) } } },
);

async function main() {
    const file = arg('--file');
    if (!file) throw new Error('--file required');
    const labels = JSON.parse(fs.readFileSync(file, 'utf8'));
    await connectDB();

    const bad = [];
    for (const L of labels) {
        const errs = validate(L);
        const doc = await findDoc(L);
        if (!doc) errs.push('not found');
        const text = doc ? textOf(L, doc) : '';
        if (doc && /[ऀ-෿]/.test(text) && !L.t) errs.push('Indic text needs an English translation (t)');
        if (errs.length) bad.push(`${L.kind} ${L.id}: ${errs.join(', ')}`);
    }
    console.log(`[ka_apply_review] ${labels.length} labels, ${bad.length} invalid`);
    bad.forEach((b) => console.log(`  ✗ ${b}`));
    if (bad.length || !APPLY) {
        console.log(APPLY ? 'Nothing written — fix the invalid labels first.' : 'Validation only. Re-run with --apply to write.');
        await mongoose.disconnect();
        process.exit(bad.length ? 1 : 0);
    }

    const settings = await Settings.findOne({ id: 'global_settings' });
    const keywords = await Keyword.find({ is_active: true });
    const tally = { ok: 0, mismatch: 0, failed: 0 };
    const mismatches = [];

    for (const [i, L] of labels.entries()) {
        try {
            let stance = null;
            if (L.kind === 'article') {
                const art = await NewsArticle.findById(L.id).lean();
                const res = await withManualReview(buildAnswer(L, textForArticle(art)), () => analyzeArticle(art, { force: true }));
                if (!res) throw new Error('article analysis did not complete');
                await mongoose.connection.db.collection('newsarticles').updateOne({ _id: art._id }, { $set: { manual_review: { reviewer: 'claude-manual-review', reviewed_at: new Date(), labels_file: path.basename(file) } } });
                stance = res.update.political_stance;
            } else if (L.kind === 'comment') {
                const reply = await Comment.findOne({ id: L.id }).lean();
                const parent = await Content.findOne({ id: reply.content_id }).select('text platform').lean();
                if (!await withManualReview(buildAnswer(L, reply.text), () => analyzeReply(reply, parent))) throw new Error('analysis did not complete');
                await markReviewed('comments', L.id, file);
                stance = (await Comment.findOne({ id: L.id }).lean()).analysis?.stance;
            } else if (L.kind === 'content') {
                const content = await Content.findOne({ id: L.id });
                const text = `${content.text || ''} ${content.scraped_content || ''}`;
                const analysis = await withManualReview(buildAnswer(L, text), () => performFullAnalysis(content, settings, keywords, { skipAlert: true }));
                if (!analysis) throw new Error('analysis did not complete');
                const source = content.source_id ? await Source.findOne({ id: content.source_id }).select('category').lean() : null;
                // A post collected only by an EVENT (no monitored profile) belongs on the
                // Events page; the event scanner never raises an ordinary alert for it,
                // so neither does the review.
                const eventOnly = !content.source_id && Array.isArray(content.event_ids) && content.event_ids.length > 0;
                if (!eventOnly) {
                    const velocity = await checkVelocity(content, settings);
                    await upsertAlertForContent({ content, analysis, velocity, source, settings });
                }
                await markReviewed('contents', L.id, file);
                const a = await mongoose.connection.db.collection('analyses').findOne({ content_id: L.id }, { sort: { _id: -1 } });
                stance = a && a.llm_analysis && a.llm_analysis.stance;
            } else {
                const g = await Grievance.findOne({ id: L.id }).lean();
                const text = (g.content && (g.content.full_text || g.content.text)) || '';
                await withManualReview(buildAnswer(L, text), () => analyzeGrievanceContent(L.id, text, g.platform || 'x'));
                const after = await Grievance.findOne({ id: L.id }).lean();
                if (after.analysis_status !== 'complete' && !after.analysis_completed_at) throw new Error(`analysis not complete (${after.analysis_error || '?'})`);
                // X mentions are saved before their analysis, so they have no location yet.
                if (!after.detected_location?.location_found && !after.detected_location?.source) await extractAndSaveLocation(L.id, text, g.posted_by || {}, { tagged_account: g.tagged_account });
                await markReviewed('grievances', L.id, file);
                stance = after.analysis && after.analysis.stance;
            }
            if (STANCE_OK[L.st].includes(stance)) tally.ok += 1;
            else { tally.mismatch += 1; mismatches.push(`${L.kind} ${L.id}: expected ${L.st}, engine ${stance} — ${L.why}`); }
        } catch (err) {
            tally.failed += 1;
            console.warn(`  ✗ ${L.kind} ${L.id}: ${err.message}`);
        }
        if ((i + 1) % 25 === 0) console.log(`  …${i + 1}/${labels.length}`);
    }

    console.log(`\n[ka_apply_review] written: ${tally.ok + tally.mismatch}  stance as expected: ${tally.ok}  stance differs: ${tally.mismatch}  failed: ${tally.failed}`);
    mismatches.forEach((m) => console.log(`  ≠ ${m}`));
    await mongoose.disconnect();
    process.exit(tally.failed ? 1 : 0);
}

main().catch(async (err) => { console.error(err); try { await mongoose.disconnect(); } catch (_) { /* */ } process.exit(1); });
