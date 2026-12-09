/**
 * llmProvider
 * ─────────────────────────────────────────────────────────────────
 * Single entry point used by every downstream LLM consumer
 * (llmService, politicalSentimentService, bskRelevanceFilterService,
 * locationClassifierService).
 *
 * Strategy is controlled by `GlobalProfileSettings.flags.llm_provider`:
 *   'ollama'   — Ollama only; error if it fails
 *   'rapidapi' — RapidAPI only; error if it fails
 *   'auto'     — try Ollama first; on failure fall back to RapidAPI
 *
 * If the settings document is missing or the flag is unset, defaults
 * to 'auto'. The flag is cached for FLAG_CACHE_MS so we don't hit
 * Mongo on every classification call.
 */

const { AsyncLocalStorage } = require('async_hooks');
const ollama = require('./ollamaLLMService');
const rapidapi = require('./rapidApiLLMService');

let GlobalProfileSettings = null;
try { GlobalProfileSettings = require('../models/GlobalProfileSettings'); } catch (_) { /* optional during tests */ }

const FLAG_CACHE_MS = parseInt(process.env.LLM_PROVIDER_FLAG_CACHE_MS || '30000', 10);
let cachedProvider = null;
let cachedAt = 0;

/**
 * Per-call-tree provider pin, scoped via AsyncLocalStorage rather than a
 * global/DB flag. Lets one caller (e.g. YouTube Live) guarantee a single
 * provider — and therefore guarantee RapidAPI is never reached — for
 * everything that happens inside its own call, without touching the shared
 * GlobalProfileSettings flag that every other caller (Grievances, RSS, etc.)
 * still reads normally. Nothing outside a withForcedProvider() scope is
 * affected: resolveProvider() falls through to the existing DB-flag lookup.
 */
const providerOverrideStorage = new AsyncLocalStorage();

function withForcedProvider(provider, fn) {
  return providerOverrideStorage.run(provider, fn);
}

/**
 * MANUAL REVIEW MODE (scripts/ka_collect.js, scripts/ka_apply_review.js).
 *
 *   withCollectOnly(fn)            — every LLM call inside fn throws
 *       MANUAL_REVIEW_PENDING, so posts are fetched and stored but their
 *       analysis is left 'pending' (no Ollama load, no alert yet).
 *   withManualReview(answer, fn)   — every LLM call inside fn returns the
 *       human reviewer's answer for THIS post instead of calling a model:
 *       the categorisation prompt gets `answer.categorize`, the political
 *       extraction prompt gets `answer.political`. The whole pipeline after
 *       the model (stance engine, alerts, grievance fields, location) runs
 *       unchanged, so a reviewed record has exactly the fields a model-
 *       analysed one has. Any other prompt throws, so nothing can silently
 *       fall through to a model.
 *
 * Scoped with AsyncLocalStorage, so the running server is never affected.
 */
const manualReviewStorage = new AsyncLocalStorage();
const MANUAL_PENDING = 'MANUAL_REVIEW_PENDING';

function withCollectOnly(fn) {
  return manualReviewStorage.run({ mode: 'collect' }, fn);
}

function withManualReview(answer, fn) {
  return manualReviewStorage.run({ mode: 'answer', answer }, fn);
}

/** The reviewer's answer when running inside withManualReview, else null. */
function currentManualAnswer() {
  const s = manualReviewStorage.getStore();
  return s && s.mode === 'answer' ? s.answer : null;
}

function isCollectOnly() {
  const s = manualReviewStorage.getStore();
  return !!(s && s.mode === 'collect');
}

/** null ⇒ not in manual mode; otherwise the reply (or a throw). */
function manualReply(opts) {
  const s = manualReviewStorage.getStore();
  if (!s) return null;
  if (s.mode === 'collect') throw new Error(MANUAL_PENDING);
  const prompt = String((opts && (opts.prompt || (opts.messages || []).map((m) => m.content).join('\n'))) || '');
  if (prompt.includes('JOB 1: CONTENT MODERATION')) return { ...s.answer.categorize };
  if (prompt.includes('You are a factual extractor for political media monitoring')) return { ...s.answer.political };
  throw new Error('manual review: unexpected LLM prompt (no reviewed answer for it)');
}

async function getProvider() {
  if (cachedProvider && Date.now() - cachedAt < FLAG_CACHE_MS) return cachedProvider;
  // With no settings flag, .env PRIMARY_LLM_PROVIDER decides (JSP: 'ollama'),
  // so an Ollama hiccup leaves the post pending for retry instead of silently
  // calling RapidAPI. 'auto' only when neither is set.
  const envDefault = String(process.env.PRIMARY_LLM_PROVIDER || '').trim().toLowerCase();
  let value = ['ollama', 'rapidapi', 'auto'].includes(envDefault) ? envDefault : 'auto';
  try {
    if (GlobalProfileSettings) {
      const doc = await GlobalProfileSettings.findOne({ id: 'global' }).lean();
      const raw = doc?.flags?.llm_provider;
      if (raw === 'ollama' || raw === 'rapidapi' || raw === 'auto') value = raw;
    }
  } catch (err) {
    console.warn('[llmProvider] failed to read GlobalProfileSettings.flags.llm_provider:', err.message);
  }
  cachedProvider = value;
  cachedAt = Date.now();
  return value;
}

async function resolveProvider() {
  const forced = providerOverrideStorage.getStore();
  if (forced) return forced;
  return getProvider();
}

function invalidateProviderCache() {
  cachedProvider = null;
  cachedAt = 0;
}

async function chatCompletion(opts) {
  const manual = manualReply(opts);
  if (manual) return JSON.stringify(manual);
  const provider = await resolveProvider();
  if (provider === 'ollama') return ollama.chatCompletion(opts);
  if (provider === 'rapidapi') return rapidapi.chatCompletion(opts);
  try {
    return await ollama.chatCompletion(opts);
  } catch (err) {
    console.warn('[llmProvider] ollama failed, falling back to rapidapi:', err.message);
    return rapidapi.chatCompletion(opts);
  }
}

async function chatJson(opts) {
  const manual = manualReply(opts);
  if (manual) return manual;
  const provider = await resolveProvider();
  if (provider === 'ollama') return ollama.chatJson(opts);
  if (provider === 'rapidapi') return rapidapi.chatJson(opts);
  try {
    return await ollama.chatJson(opts);
  } catch (err) {
    console.warn('[llmProvider] ollama failed, falling back to rapidapi:', err.message);
    return rapidapi.chatJson(opts);
  }
}

module.exports = {
  chatCompletion,
  chatJson,
  extractJson: ollama.extractJson,
  getProvider,
  invalidateProviderCache,
  withForcedProvider,
  withCollectOnly,
  withManualReview,
  currentManualAnswer,
  isCollectOnly,
  MANUAL_PENDING,
};
