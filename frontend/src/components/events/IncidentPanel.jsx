import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Shield, AlertTriangle, Quote, MessageSquareWarning, Heart, Download } from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { downloadHtmlAsPdf } from '../../lib/incidentReport';
import { buildMonitoringReportHtml } from '../../lib/monitoringReport';
import { buildIncidentBriefHtml, incidentBriefChrome } from '../../lib/incidentBrief';

/*
 * Incident analysis on the Events page, for an event with analysis.mode
 * 'incident' (e.g. the Mahesh Babu Foundation event). Sentiment is towards the
 * event's subject, read per post and per reply (eventIncidentAnalysisService).
 *
 *   IncidentBadges / IncidentFooter  – the verdict on each content card, laid out
 *                                      like the grievance cards (badge top-right,
 *                                      coloured edge, reasons below)
 *   IncidentAnalysisDialog           – the full breakdown (Export ▸ View analysis)
 *   downloadIncidentPdf              – the report (Export ▸ Incident report)
 */

const n = (v) => Number(v || 0).toLocaleString('en-IN');
const PLATFORM = { x: 'X (Twitter)', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', unknown: 'Other' };
const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');

/* ── per-card ─────────────────────────────────────────────────────────── */

/** Which feed filter a post falls in. A post that is not negative itself but draws negative replies still spreads it. */
export const incidentBucket = (item) => {
  const v = item?.incident;
  if (v?.sentiment === 'negative' || (item?.incident_replies?.negative || 0) > 0) return 'negative';
  if (!v) return 'pending';
  return v.sentiment === 'supportive' ? 'supportive' : 'neutral';
};

/** Card edge colour, as on grievance cards. */
export const incidentEdge = (item) => {
  const b = incidentBucket(item);
  return b === 'negative' ? 'border-l-[3px] border-l-red-500'
    : b === 'supportive' ? 'border-l-[3px] border-l-green-500'
      : b === 'neutral' ? 'border-l-[3px] border-l-slate-400' : '';
};

const SENTIMENT_BADGE = {
  negative: { cls: 'bg-red-100 text-red-700 ring-red-200', label: 'Negative' },
  supportive: { cls: 'bg-green-100 text-green-700 ring-green-200', label: 'Supportive' },
  neutral: { cls: 'bg-slate-100 text-slate-700 ring-slate-200', label: 'Neutral' },
};
const chip = 'inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ring-1 whitespace-nowrap';

export const IncidentBadges = ({ item }) => {
  const v = item?.incident;
  if (!v) return <span className={cn(chip, 'mr-1 bg-amber-50 text-amber-700 ring-amber-200')}><Loader2 className="h-2.5 w-2.5 animate-spin" />Analysing</span>;
  const s = SENTIMENT_BADGE[v.sentiment] || SENTIMENT_BADGE.neutral;
  return (
    <div className="flex items-center gap-1 flex-wrap justify-end mr-1">
      <span className={cn(chip, s.cls)}><Shield className="h-2.5 w-2.5" />{v.about === false ? 'Not about it' : s.label}</span>
      {v.sentiment === 'negative' && v.category && <span className={cn(chip, 'bg-violet-50 text-violet-700 ring-violet-200')}>{v.category}</span>}
      {v.sentiment === 'negative' && v.severity && v.severity !== 'low' && (
        <span className={cn(chip, v.severity === 'high' ? 'bg-orange-100 text-orange-700 ring-orange-300' : 'bg-yellow-100 text-yellow-700 ring-yellow-300')}>
          <AlertTriangle className="h-2.5 w-2.5" />{v.severity === 'high' ? 'High' : 'Medium'}
        </span>
      )}
    </div>
  );
};

export const IncidentFooter = ({ item }) => {
  const v = item?.incident;
  const r = item?.incident_replies;
  const showVerdict = v && v.about !== false && (v.summary || v.evidence);
  const negReplies = r?.negative_items || [];
  if (!showVerdict && !r) return null;
  return (
    <div className="border-t border-slate-200/70 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5 space-y-2 text-xs">
      {showVerdict && (
        <div className="space-y-1">
          {v.summary && <div className="text-slate-700 dark:text-slate-200"><span className="font-semibold">Analysis: </span>{v.summary}</div>}
          {v.evidence && (
            <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400 italic">
              <Quote className="h-3 w-3 mt-0.5 shrink-0" />"{v.evidence}"
            </div>
          )}
        </div>
      )}
      {r && (
        <div>
          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
            <MessageSquareWarning className="h-3.5 w-3.5" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">Replies</span>
            <span><b className="text-red-600">{n(r.negative)}</b> negative</span>·
            <span><b className="text-green-700">{n(r.supportive)}</b> supportive</span>·
            <span>{n(r.neutral)} neutral</span>
            {r.pending > 0 && <>·<span className="text-amber-600">{n(r.pending)} still to analyse</span></>}
          </div>
          {negReplies.length > 0 && (
            <div className="mt-1.5 space-y-1.5">
              {negReplies.slice(0, 5).map((c, i) => (
                <div key={i} className="rounded-lg border border-red-100 dark:border-red-900 border-l-[3px] border-l-red-400 bg-white dark:bg-slate-900 px-2.5 py-1.5">
                  <div className="flex items-center gap-2 text-[10.5px] text-slate-500">
                    <b className="text-slate-700 dark:text-slate-200">{c.author}</b>
                    <span className="inline-flex items-center gap-0.5"><Heart className="h-2.5 w-2.5" />{n(c.likes)}</span>
                    {c.category && <span className="text-violet-700">{c.category}</span>}
                    {c.severity === 'high' && <span className="text-orange-700 font-semibold">High</span>}
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 line-clamp-3">{c.text}</div>
                  {c.summary && <div className="text-slate-500 italic">{c.summary}</div>}
                </div>
              ))}
              {negReplies.length > 5 && <div className="text-[10.5px] text-slate-500">+{negReplies.length - 5} more negative replies (in the report)</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ── report ───────────────────────────────────────────────────────────── */

/**
 * The incident report in the public discussion monitoring report template (the
 * same layout as the leader reports): GET /events/:id/incident-report →
 * buildMonitoringReportHtml → PDF.
 */
export const downloadIncidentPdf = async (eventId) => {
  const id = toast.loading('Building the incident report…');
  try {
    const res = await api.get(`/events/${eventId}/incident-report`, { timeout: 120000 });
    const data = res.data.data;
    const html = buildMonitoringReportHtml(data, { appName: 'JSP Political Watch' });
    const name = `${String(data.meta?.name || 'Incident').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '')}_${data.window?.from || ''}_to_${data.window?.to || ''}`;
    const how = await downloadHtmlAsPdf(html, name, api, { footer: 'page' });
    toast.success(how === 'pdf' ? 'Incident report downloaded (PDF)' : 'PDF renderer busy — report downloaded as HTML (print it to PDF)', { id });
  } catch {
    toast.error('Could not build the incident report', { id });
  }
};

/**
 * The 2-page executive summary in the company brief template (watermark,
 * company mark, running header/footer): same data as the full report.
 */
export const downloadIncidentBriefPdf = async (eventId) => {
  const id = toast.loading('Building the executive summary…');
  try {
    const res = await api.get(`/events/${eventId}/incident-report`, { timeout: 120000 });
    const data = res.data.data;
    const html = buildIncidentBriefHtml(data);
    const name = `${String(data.meta?.name || 'Incident').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '')}_Executive_Brief_${data.window?.from || ''}_to_${data.window?.to || ''}`;
    const how = await downloadHtmlAsPdf(html, name, api, { chrome: incidentBriefChrome(data) });
    toast.success(how === 'pdf' ? 'Executive summary downloaded (PDF)' : 'PDF renderer busy — summary downloaded as HTML (print it to PDF)', { id });
  } catch {
    toast.error('Could not build the executive summary', { id });
  }
};

/* ── full breakdown ───────────────────────────────────────────────────── */

const SplitBar = ({ neg, neu, sup }) => {
  const t = neg + neu + sup;
  return (
    <div className="flex h-2 rounded-full overflow-hidden bg-gray-100 dark:bg-slate-800">
      {t > 0 && <>
        <div className="bg-red-600" style={{ width: `${(neg / t) * 100}%` }} />
        <div className="bg-slate-400" style={{ width: `${(neu / t) * 100}%` }} />
        <div className="bg-green-600" style={{ width: `${(sup / t) * 100}%` }} />
      </>}
    </div>
  );
};

export function IncidentAnalysisDialog({ eventId, open, onOpenChange }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async (range = {}) => {
    setLoading(true);
    try {
      const res = await api.get(`/events/${eventId}/incident`, { params: range });
      setData(res.data.data);
    } catch {
      toast.error('Could not load the incident analysis');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const range = () => ({ ...(from ? { from } : {}), ...(to ? { to } : {}) });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{data?.event?.name || 'Incident analysis'}</DialogTitle>
          <DialogDescription>{data ? `Sentiment towards ${data.event.subject}. Every verdict quotes the words that show it.` : 'Loading…'}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2 text-xs">
          <div><div className="text-gray-500 mb-1">From</div><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-40" /></div>
          <div><div className="text-gray-500 mb-1">To</div><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-40" /></div>
          <Button size="sm" variant="outline" onClick={() => load(range())} disabled={loading}>{loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Apply'}</Button>
          {(from || to) && <Button size="sm" variant="ghost" onClick={() => { setFrom(''); setTo(''); load(); }}>Whole event</Button>}
          <Button size="sm" className="ml-auto" onClick={() => downloadIncidentPdf(eventId)}><Download className="h-3.5 w-3.5 mr-1.5" />Download report</Button>
        </div>

        {!data ? (
          <div className="py-10 text-center text-xs text-gray-400"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Loading…</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-xs">
              {[
                ['Negative', data.sentiment.posts.negative + data.sentiment.comments.negative, 'text-red-600'],
                ['Supportive', data.sentiment.posts.supportive + data.sentiment.comments.supportive, 'text-green-700'],
                ['Neutral', data.sentiment.posts.neutral + data.sentiment.comments.neutral, 'text-slate-600'],
                ['Still to analyse', data.collected.pending, 'text-amber-600'],
              ].map(([label, v, tone]) => (
                <div key={label} className="rounded-lg border border-gray-100 dark:border-slate-800 p-2">
                  <div className={`text-lg font-bold tabular-nums ${tone}`}>{n(v)}</div>
                  <div className="text-gray-500">{label}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
              <section>
                <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">By platform</h4>
                {data.by_platform.map((p) => (
                  <div key={p.platform} className="mb-2 text-xs">
                    <div className="flex justify-between"><span>{PLATFORM[p.platform] || p.platform}</span><span className="tabular-nums text-gray-500"><b className="text-red-600">{n(p.negative)}</b> neg · <b className="text-green-700">{n(p.supportive)}</b> sup · {n(p.total)}</span></div>
                    <SplitBar neg={p.negative} neu={p.neutral} sup={p.supportive} />
                  </div>
                ))}
                {!data.by_platform.length && <div className="text-xs text-gray-400">No analysed items yet.</div>}
              </section>
              <section>
                <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">What the negative items allege</h4>
                {data.by_category.map((c) => (
                  <div key={c.category} className="flex justify-between text-xs py-0.5"><span>{c.category}</span><span className="tabular-nums font-semibold">{n(c.n)}</span></div>
                ))}
                {!data.by_category.length && <div className="text-xs text-gray-400">None yet.</div>}
                <div className="text-[11px] text-gray-500 mt-2">Severity: high {n(data.by_severity.high)} · medium {n(data.by_severity.medium)} · low {n(data.by_severity.low)}</div>
              </section>
            </div>

            <section className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">Accounts spreading negative posts</h4>
                {data.amplifiers.slice(0, 10).map((a) => (
                  <div key={`${a.platform}-${a.handle || a.author}`} className="flex justify-between text-xs py-0.5"><span className="truncate">{a.author} <span className="text-gray-400">· {PLATFORM[a.platform] || a.platform}</span></span><span className="tabular-nums">{n(a.posts)} posts · {n(a.views)} views</span></div>
                ))}
                {!data.amplifiers.length && <div className="text-xs text-gray-400">None yet.</div>}
              </div>
              <div>
                <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">Hashtags in negative items</h4>
                <div className="flex flex-wrap gap-1">{data.hashtags.map((h) => <span key={h.tag} className="text-[11px] rounded bg-gray-100 dark:bg-slate-800 px-1.5 py-0.5">{h.tag} · {n(h.n)}</span>)}</div>
                {!data.hashtags.length && <div className="text-xs text-gray-400">None yet.</div>}
              </div>
            </section>

            <section className="mt-3">
              <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">Most-liked negative replies and comments</h4>
              <div className="space-y-2">
                {data.top_negative_comments.slice(0, 10).map((c, i) => (
                  <a key={`${c.post_url}-${i}`} href={c.post_url || undefined} target="_blank" rel="noopener noreferrer" className="block rounded-lg border border-gray-100 dark:border-slate-800 border-l-4 border-l-red-400 px-3 py-2 text-xs hover:bg-gray-50 dark:hover:bg-slate-800">
                    <div className="text-gray-500"><b className="text-gray-800 dark:text-gray-100">{c.author || 'Unknown'}</b> · {PLATFORM[c.platform] || c.platform} · {n(c.likes)} likes · {fmt(c.published_at)} · <span className="text-red-700">{c.category}</span></div>
                    <div className="text-gray-800 dark:text-gray-200 line-clamp-2">{c.text}</div>
                    <div className="text-gray-500 italic">{c.summary}</div>
                  </a>
                ))}
                {!data.top_negative_comments.length && <div className="text-xs text-gray-400">None yet.</div>}
              </div>
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
