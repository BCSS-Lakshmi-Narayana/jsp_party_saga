/**
 * Verdicts on the Events page: the same stance words and colours as the
 * Mentions cards (lib/sentiment.js), for an event's posts and their replies.
 */
import React from 'react';
import { ExternalLink, Heart, Shield } from 'lucide-react';
import { getGrievanceStance, getReasoning, needsReview } from '../../lib/sentiment';

const STANCES = [
  { key: 'all', label: 'All', dot: '' },
  { key: 'supportive', label: 'Supportive', dot: 'bg-emerald-500' },
  { key: 'opposing', label: 'Opposing', dot: 'bg-red-500' },
  { key: 'neutral', label: 'Neutral', dot: 'bg-slate-400' },
];

const tab = (on) => `inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${on
  ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
  : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-slate-800'}`;

/** One line above the posts: what to list, by stance and platform, and the balance of opinion. */
export const EventToolbar = ({ counts, kind, onKind, postCount, replyCount, stance, onStance, platforms, platform, onPlatform, views }) => {
  const n = (key) => (key === 'all' ? counts.total : counts[key]) || 0;
  const sided = n('supportive') + n('opposing');
  const support = sided ? Math.round((n('supportive') / sided) * 100) : 0;
  return (
    <div className="shrink-0 border-b border-gray-200 bg-white px-4 py-2 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-0.5" role="group" aria-label="Posts or replies">
          {[['posts', 'Posts', postCount], ['replies', 'Replies', replyCount]].map(([key, label, count]) => (
            <button key={key} type="button" aria-pressed={kind === key} onClick={() => onKind(key)} className={tab(kind === key)}>
              {label} <span className="tabular-nums">{count}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-0.5" role="group" aria-label="Stance">
          {STANCES.map((s) => (
            <button key={s.key} type="button" aria-pressed={stance === s.key} onClick={() => onStance(s.key)} className={tab(stance === s.key)}>
              {s.dot && <span className={`h-2 w-2 rounded-full ${s.dot}`} />}
              {s.label} <span className="tabular-nums">{n(s.key)}</span>
            </button>
          ))}
        </div>
        <select value={platform} onChange={(e) => onPlatform(e.target.value)} aria-label="Platform"
          className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs font-medium text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-200">
          {platforms.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <p className="ml-auto text-xs text-gray-600 dark:text-gray-300">
          {[sided > 0 && `${support}% of those taking a side support`, views > 0 && `${views.toLocaleString('en-IN')} views`,
            n('pending') > 0 && `${n('pending')} being labelled`, n('unrelated') > 0 && `${n('unrelated')} unrelated hidden`].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>
  );
};

/** The stance label, drawn inside a card. */
export const StanceBadge = ({ item }) => {
  if (!item?.analysis) return <span className="text-[11px] text-gray-500 dark:text-gray-400">Being labelled</span>;
  const stance = getGrievanceStance(item);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${stance.cls}`}>
      <Shield className="h-3 w-3" />{stance.label}
    </span>
  );
};

/** Notes the model writes about safety or about having nothing to say are not a reason. */
const FILLER = /does not contain|without (expressing|any)|no (clear|specific) target|harmful|hate speech/i;

/** Why it got that label, at the foot of a card. */
export const VerdictNote = ({ item }) => {
  if (!item?.analysis) return null;
  const topic = item.analysis.topic || item.analysis.llm_analysis?.campaign_topic;
  const why = [getReasoning(item), item.analysis.explanation].find((t) => t && !FILLER.test(t)) || '';
  if (!topic && !why) return null;
  return (
    <p className="border-t border-gray-100 px-4 py-2.5 text-[12px] leading-snug text-gray-600 dark:border-slate-800 dark:text-gray-300">
      {topic && <span className="font-semibold">{topic}. </span>}
      {why}
      {needsReview(item) && !item.manual_review && <span className="text-amber-700 dark:text-amber-400"> Needs review.</span>}
    </p>
  );
};

export const ReplyCard = ({ reply }) => (
  <article className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900">
    <div className="p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{reply.author}</div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">
            {new Date(reply.published_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            {reply.likes > 0 && <span className="ml-2 inline-flex items-center gap-1"><Heart className="h-3 w-3" />{reply.likes}</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StanceBadge item={reply} />
          <a href={reply.url} target="_blank" rel="noopener noreferrer" aria-label="Open the reply" className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-800 dark:text-gray-200">{reply.text}</p>
      {reply.reply_to?.text && (
        <p className="mt-2 line-clamp-2 break-words text-[12px] text-gray-500 dark:text-gray-400">
          Reply to {reply.reply_to.author}: {reply.reply_to.text}
        </p>
      )}
    </div>
    <VerdictNote item={reply} />
  </article>
);
