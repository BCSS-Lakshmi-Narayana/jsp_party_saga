import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, RotateCcw, LogIn, Maximize2, Minimize2,
  MessageSquare, Youtube, Newspaper, Twitter, Instagram, Languages, MapPin, Tag, Shield, Siren, TrendingUp,
  Gauge, Bell, Map as MapIcon, Users, CheckCircle2, ArrowRight, Filter, FileText, Sparkles,
  Calendar, Crown, Download, Scale,
} from 'lucide-react';
import PortraitImg from '../PortraitImg';
import { PARTY_HERO, BRAND } from '../../config/partyMedia';

/* ──────────────────────────────────────────────────────────────────────────
   The login page's film. Plays inline on the left of the login page, loops,
   starts MUTED. Minimised: only Sound (and a full-screen icon). Full screen:
   the full player.

   Every post, label and number here is ILLUSTRATIVE — the login page is public
   and must never show client data. Leader rows use roles, not real names, so
   a made-up figure can never be read as a real leader's rating.
   ────────────────────────────────────────────────────────────────────────── */

// Jana Sena colours: party red and white. SAFFRON is kept as the accent's
// name so the scene code below is unchanged; it now holds the party red.
const SAFFRON = '#E11D2A';
const GREEN = '#FFFFFF';
const RING = `linear-gradient(180deg, ${SAFFRON} 0 50%, ${GREEN} 50% 100%)`;

const CSS = `
.kpw-film{position:relative;overflow:hidden;color:#fff;
  background:radial-gradient(1100px 760px at 72% 38%,#5a0a12 0%,#2a0408 55%,#120204 100%)}
.kpw-film:fullscreen{width:100vw;height:100vh}
.kpw-film::before{content:'';position:absolute;inset:0;pointer-events:none;z-index:0;
  background:linear-gradient(115deg,transparent 40%,rgba(225,29,42,.08) 50%,transparent 60%);background-size:300% 100%;animation:kpwSweep 9s linear infinite}
.kpw-film.paused *, .kpw-film.paused *::before, .kpw-film.paused::before{animation-play-state:paused!important}
@keyframes kpwSweep{from{background-position:100% 0}to{background-position:-100% 0}}
@keyframes kpwRise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@keyframes kpwPop{0%{opacity:0;transform:scale(.7)}70%{transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}
@keyframes kpwSlideL{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:none}}
@keyframes kpwStream{0%{opacity:0;transform:translateY(60px)}12%{opacity:1;transform:none}85%{opacity:1}100%{opacity:.4}}
@keyframes kpwGrow{from{width:0}to{width:var(--w)}}
@keyframes kpwBar{from{height:0}to{height:var(--h)}}
@keyframes kpwPulse{0%,100%{box-shadow:0 0 0 0 rgba(243,112,34,.55)}50%{box-shadow:0 0 0 14px rgba(243,112,34,0)}}
@keyframes kpwSpin{to{transform:rotate(360deg)}}
@keyframes kpwDot{0%{opacity:.15;transform:scale(.6)}100%{opacity:1;transform:scale(1)}}
@keyframes kpwFan{from{opacity:0;transform:translateY(30px) rotate(0)}to{opacity:1;transform:translateY(0) rotate(var(--r))}}
.kpw-a{opacity:0;animation:kpwRise .7s cubic-bezier(.2,.7,.2,1) forwards}
.kpw-pop{opacity:0;animation:kpwPop .55s cubic-bezier(.2,.7,.2,1) forwards}
.kpw-sl{opacity:0;animation:kpwSlideL .7s cubic-bezier(.2,.7,.2,1) forwards}
.kpw-card{background:rgba(255,255,255,.075);border:1px solid rgba(255,255,255,.15);border-radius:16px;backdrop-filter:blur(6px)}
.kpw-kt em{font-style:normal;color:${SAFFRON}}
`;

const d = (s) => ({ animationDelay: `${s}s` });

const Kinetic = ({ lines, start = 0, size = 'text-6xl' }) => (
  <div className={`kpw-kt font-heading font-extrabold leading-[1.05] tracking-tight ${size}`}>
    {lines.map((l, i) => (
      <div key={i} className="kpw-a" style={d(start + i * 0.55)} dangerouslySetInnerHTML={{ __html: l }} />
    ))}
  </div>
);

const Sub = ({ children, at = 2 }) => (
  <div className="kpw-a mt-5 text-sm font-mono tracking-[0.26em] uppercase text-white/60" style={d(at)}>{children}</div>
);

const Chip = ({ children, tone = 'slate', at, icon: Icon, big = false }) => {
  const tones = {
    red: 'bg-rose-500/20 text-rose-100 ring-rose-400/40',
    green: 'bg-emerald-500/20 text-emerald-100 ring-emerald-400/40',
    saffron: 'bg-orange-500/20 text-orange-100 ring-orange-400/40',
    slate: 'bg-white/10 text-white/90 ring-white/20',
  };
  return (
    <span className={`kpw-pop inline-flex items-center gap-1.5 rounded-full font-semibold ring-1 ${big ? 'px-4 py-2 text-base' : 'px-3 py-1.5 text-sm'} ${tones[tone]}`} style={d(at)}>
      {Icon && <Icon className="h-4 w-4" />}{children}
    </span>
  );
};

const CountUp = ({ to, at = 0, suffix = '' }) => {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf; let start;
    const t = setTimeout(() => {
      const step = (ts) => {
        if (!start) start = ts;
        const p = Math.min(1, (ts - start) / 1200);
        setV(Math.round(to * (1 - (1 - p) ** 3)));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, at * 1000);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [to, at]);
  return <>{v.toLocaleString('en-IN')}{suffix}</>;
};

const Bar = ({ w, at, color = SAFFRON, h = 'h-2.5' }) => (
  <div className={`flex-1 ${h} rounded-full bg-white/10 overflow-hidden`}>
    <div className="h-full rounded-full" style={{ '--w': `${w}%`, width: 0, background: color, animation: 'kpwGrow 1.1s ease forwards', animationDelay: `${at}s` }} />
  </div>
);

const Split = ({ left, right, ratio = 'grid-cols-[1fr_1.15fr]' }) => (
  <div className={`grid ${ratio} gap-12 items-center w-full max-w-[1040px]`}>{left}{right}</div>
);

const PLATFORM = { x: Twitter, ig: Instagram, yt: Youtube, news: Newspaper, fb: MessageSquare };
const STANCE = {
  sup: ['Supportive', 'green', CheckCircle2],
  opp: ['Opposing', 'red', Shield],
  neu: ['Neutral', 'slate', Scale],
};

/* ─── the scenes (drawn on a fixed 1120 × 630 stage) ─────────────────── */
const SCENES = [
  {
    n: 'Andhra Pradesh is talking', d: 7500,
    cap: 'Every minute, people across Andhra Pradesh talk about Pawan Kalyan, Jana Sena and the government — on X, Instagram, YouTube, Facebook and in the news.',
    render: () => {
      const posts = [
        ['x', 'మా ఊరి రోడ్డు గుంతలమయం, రోజూ ప్రమాదాలే', '2 min'],
        ['news', 'Farmers demand Annadata Sukhibhava dues', '5 min'],
        ['ig', 'Palle Panduga — new CC roads in our village 🙌', '6 min'],
        ['yt', 'Deputy CM tours Pithapuram, reviews works', '8 min'],
        ['x', 'Where is the Super Six for the unemployed?', '11 min'],
        ['fb', 'తాగునీటి పథకం పూర్తయింది, ధన్యవాదాలు', '14 min'],
      ];
      return (
        <Split
          left={<div><Kinetic lines={['Andhra Pradesh is talking.', 'Every minute.', '<em>In every language.</em>']} /><Sub at={2.2}>X · Instagram · YouTube · Facebook · News</Sub></div>}
          right={(
            <div className="relative h-[420px]">
              {posts.map(([p, t, ago], i) => {
                const Icon = PLATFORM[p];
                return (
                  <div key={i} className="kpw-card absolute inset-x-0 flex items-center gap-3 px-5 py-3"
                    style={{ top: `${i * 70}px`, opacity: 0, animation: 'kpwStream 6.8s ease forwards', animationDelay: `${0.3 + i * 0.5}s` }}>
                    <span className="grid place-items-center h-10 w-10 rounded-full bg-white/10"><Icon className="h-5 w-5" /></span>
                    <span className="flex-1 text-lg truncate">{t}</span>
                    <span className="text-sm text-white/50">{ago}</span>
                  </div>
                );
              })}
            </div>
          )}
        />
      );
    },
  },
  {
    n: 'Every post is read', d: 9000,
    cap: 'Each post is read and translated, then given one verdict — supportive, neutral or opposing — with its issue, place and risk.',
    render: () => (
      <Split
        left={<div><Kinetic lines={['Every post', 'is <em>read.</em>']} /><Sub at={1.5}>Telugu · Hindi · English · one verdict</Sub></div>}
        right={(
          <div className="kpw-card p-7 kpw-sl" style={d(0.4)}>
            <div className="flex items-center gap-2 text-white/60"><Twitter className="h-4 w-4" /> a citizen · 2 min ago</div>
            <p className="mt-3 text-2xl leading-snug">మా ఊరి రోడ్డు గుంతలమయం సార్, రోజూ ప్రమాదాలే. ఎవరూ పట్టించుకోవడం లేదు.</p>
            <div className="kpw-a mt-4 flex items-start gap-2 text-lg text-white/85" style={d(1.6)}>
              <Languages className="h-5 w-5 mt-1 text-orange-300 shrink-0" />
              <span className="italic">“Our village road is full of potholes, sir — accidents every day. Nobody cares.”</span>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <Chip tone="red" at={3.0} icon={Shield} big>Opposing</Chip>
              <Chip at={3.6} icon={Tag} big>Roads &amp; Transport</Chip>
              <Chip at={4.2} icon={MapPin} big>Kakinada</Chip>
              <Chip tone="saffron" at={4.8} icon={Siren} big>High risk</Chip>
            </div>
          </div>
        )}
      />
    ),
  },
  {
    n: 'Leader & constituency', d: 8500,
    cap: 'Every post is mapped to the leader and constituency it names — starting with the Deputy Chief Minister, then every minister and MLA.',
    render: () => {
      // Tags sit on the LEFT and RIGHT only, so none can land on the portrait
      // or on the name underneath it. [label, x offset, y offset, saffron?]
      const tags = [
        ['Deputy Chief Minister', -320, -120, true], ['Deputy CM Office', -345, 0], ['Cabinet', -320, 120],
        ['Party', 320, -120], ['Districts', 345, 0], ['Constituencies', 320, 120],
      ];
      return (
        <div className="relative w-full max-w-[1040px] h-[470px] grid place-items-center">
          <div className="absolute top-0 left-0"><Kinetic size="text-5xl" lines={['Who is it', '<em>about?</em>']} /></div>
          <div className="relative h-60 w-60">
            <div className="absolute -inset-8 rounded-full border border-dashed border-white/20" style={{ animation: 'kpwSpin 30s linear infinite' }} />
            <div className="kpw-pop relative h-60 w-60 rounded-full p-[6px]" style={{ ...d(0.3), background: RING }}>
              <div className="h-full w-full rounded-full overflow-hidden">
                <PortraitImg src={PARTY_HERO.src} alt={PARTY_HERO.alt} className="h-full w-full object-cover" />
              </div>
            </div>
          </div>
          {tags.map(([t, x, y, hot], i) => (
            <div key={t} className="absolute" style={{ left: `calc(50% + ${x}px)`, top: `calc(50% - 30px + ${y}px)`, transform: 'translate(-50%,-50%)' }}>
              <Chip tone={hot ? 'saffron' : 'green'} at={1.1 + i * 0.4} big>{t}</Chip>
            </div>
          ))}
          <div className="kpw-a absolute bottom-0 text-center" style={d(3.9)}>
            <div className="font-heading text-3xl font-bold">The Deputy Chief Minister</div>
            <div className="text-xs tracking-[0.3em] uppercase text-white/60">then every minister &amp; MLA</div>
          </div>
        </div>
      );
    },
  },
  {
    n: 'Intelligence Brief', d: 10000,
    cap: 'The Intelligence Brief turns it all into decisions for the Deputy CM — what is working, what needs attention, and the evidence behind every number.',
    render: () => (
      <div className="w-full max-w-[1040px]">
        <Kinetic size="text-5xl" lines={['The <em>Intelligence Brief.</em>']} />
        <div className="mt-6 grid grid-cols-4 gap-3">
          {[['Mentions', 1248, '', Users], ['Supportive', 41, '%', CheckCircle2], ['Opposing', 37, '%', Shield], ['Alerts', 96, '', Bell]].map(([l, v, s, Icon], i) => (
            <div key={l} className="kpw-card p-5 kpw-a" style={d(0.6 + i * 0.25)}>
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-white/60"><Icon className="h-4 w-4" />{l}</div>
              <div className="mt-1 text-4xl font-bold tabular-nums"><CountUp to={v} at={0.8 + i * 0.25} suffix={s} /></div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-5 gap-3">
          <div className="kpw-card p-5 col-span-3 kpw-sl" style={d(2.6)}>
            <div className="text-xs uppercase tracking-wider text-orange-300 font-semibold">Needs attention</div>
            <div className="mt-1 text-xl font-semibold">Roads &amp; Transport: 88% of those taking a side are against us</div>
            <div className="mt-2 text-white/65">Recurring: potholes · traffic · tunnel road</div>
            <div className="mt-4 inline-flex items-center gap-1.5 font-semibold text-orange-300 rounded-full px-4 py-1.5 ring-1 ring-orange-400/50"
              style={{ animation: 'kpwPulse 1.6s ease 4.2s infinite' }}>
              See the evidence <ArrowRight className="h-4 w-4" />
            </div>
          </div>
          <div className="kpw-card p-5 col-span-2 kpw-sl" style={d(3.2)}>
            <div className="text-xs uppercase tracking-wider text-white/60">Supportive, last 7 days</div>
            <div className="mt-3 flex items-end gap-2 h-28">
              {[38, 52, 44, 61, 57, 70, 64].map((h, i) => (
                <div key={i} className="flex-1 rounded-t" style={{ '--h': `${h}%`, height: 0, background: i === 5 ? SAFFRON : '#22c55e', animation: 'kpwBar .8s ease forwards', animationDelay: `${3.6 + i * 0.12}s` }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    ),
  },
  {
    n: 'Statewide MLA sentiment', d: 9000,
    cap: 'For Pawan Kalyan and every Jana Sena MLA, a sentiment score from the posts that name them — with the coalition and the opposition alongside.',
    render: () => {
      const rows = [['JSP', 'Minister · Godavari region', 72, 21], ['JSP', 'MLA · Uttarandhra', 64, 28], ['YSRCP', 'Opposition leader · Rayalaseema', 31, 58], ['TDP', 'Coalition MLA · Krishna', 56, 33], ['JSP', 'MLA · Tirupati region', 58, 30]];
      const party = { JSP: SAFFRON, TDP: '#FACC15', YSRCP: '#3B82F6' };
      return (
        <Split ratio="grid-cols-[0.85fr_1.25fr]"
          left={<div><Kinetic lines={['Every MLA.', '<em>Scored.</em>']} /><Sub at={1.5}>Jana Sena · coalition · opposition</Sub></div>}
          right={(
            <div className="kpw-card p-6 kpw-sl" style={d(0.4)}>
              <div className="flex items-center gap-2 text-sm text-white/60"><Crown className="h-4 w-4" /> Statewide MLA sentiment · most discussed</div>
              <div className="mt-4 space-y-4">
                {rows.map(([p, label, pos, neg], i) => (
                  <div key={i} className="kpw-a" style={d(0.8 + i * 0.35)}>
                    <div className="flex items-center gap-2 text-[15px]">
                      <span className="font-semibold">{label}</span>
                      <span className="rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ background: `${party[p]}33`, color: party[p] }}>{p}</span>
                      <span className="ml-auto font-bold tabular-nums" style={{ color: pos >= 50 ? '#4ade80' : '#fb7185' }}>{pos}% positive</span>
                    </div>
                    <div className="mt-1.5 flex h-2.5 rounded-full overflow-hidden bg-white/10">
                      <div style={{ '--w': `${pos}%`, width: 0, background: '#22c55e', animation: 'kpwGrow 1s ease forwards', animationDelay: `${1 + i * 0.35}s` }} />
                      <div style={{ '--w': `${neg}%`, width: 0, background: '#f43f5e', animation: 'kpwGrow 1s ease forwards', animationDelay: `${1.3 + i * 0.35}s` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        />
      );
    },
  },
  {
    n: 'Mentions & articles', d: 9000,
    cap: 'Every mention and news article sits in one feed — filter by verdict, issue, district or date, and every count opens the posts behind it.',
    render: () => {
      const items = [['x', 'opp', 'Roads & Transport', 'Village road still not laid, no action'], ['news', 'sup', 'Pensions & Welfare', 'NTR Bharosa pensions delivered at the doorstep'], ['yt', 'neu', 'Elections & Politics', 'What the local body polls mean for Jana Sena'], ['fb', 'opp', 'Water Supply', 'No drinking water in our village for three days']];
      return (
        <div className="w-full max-w-[1040px]">
          <div className="flex items-end justify-between">
            <Kinetic size="text-5xl" lines={['One feed. <em>Every source.</em>']} />
            <div className="flex gap-2 pb-1">
              <Chip tone="red" at={0.8} icon={Filter}>Opposing</Chip>
              <Chip at={1.1} icon={Tag}>Roads &amp; Transport</Chip>
              <Chip at={1.4} icon={MapPin}>Kakinada</Chip>
              <Chip at={1.7} icon={Calendar}>Last 30 days</Chip>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            {items.map(([p, st, issue, text], i) => {
              const Icon = PLATFORM[p]; const [label, tone, SIcon] = STANCE[st];
              return (
                <div key={i} className="kpw-card p-5 kpw-a" style={d(2 + i * 0.35)}>
                  <div className="flex items-center gap-2 text-sm text-white/55"><Icon className="h-4 w-4" />{p === 'news' ? 'News article' : 'Mention'}</div>
                  <div className="mt-2 text-lg leading-snug">{text}</div>
                  <div className="mt-3 flex gap-2"><Chip tone={tone} at={2.4 + i * 0.35} icon={SIcon}>{label}</Chip><Chip at={2.6 + i * 0.35} icon={Tag}>{issue}</Chip></div>
                </div>
              );
            })}
          </div>
        </div>
      );
    },
  },
  {
    n: 'Alerts in real time', d: 8000,
    cap: 'When an attack starts spreading faster than normal, an alert fires — so the team can decide within the hour how to respond.',
    render: () => (
      <Split
        left={<div><Kinetic lines={['Know <em>first.</em>', 'Act fast.']} /><Sub at={1.6}>Velocity · risk · who is behind it</Sub></div>}
        right={(
          <div className="space-y-3">
            <div className="kpw-card p-6 kpw-sl" style={{ ...d(0.6), boxShadow: '0 0 0 1px rgba(244,63,94,.45)' }}>
              <div className="flex items-center gap-2 text-rose-300 font-semibold text-lg"><Siren className="h-5 w-5" /> High-risk alert</div>
              <div className="mt-2 text-xl">An opposition post on drought relief is spreading <b className="text-orange-300">20× faster</b> than normal.</div>
              <div className="mt-5 space-y-3">
                {[['Shares', 92], ['Replies', 74], ['Reach', 85]].map(([l, w], i) => (
                  <div key={l} className="flex items-center gap-3"><span className="w-16 text-white/60">{l}</span><Bar w={w} at={1.4 + i * 0.3} color={`linear-gradient(90deg, ${SAFFRON}, #f43f5e)`} /></div>
                ))}
              </div>
            </div>
            <div className="kpw-card p-4 kpw-sl flex items-center gap-3 text-lg" style={d(3.2)}>
              <TrendingUp className="h-5 w-5 text-emerald-300" /><span>Suggested: answer with the relief released so far.</span>
            </div>
          </div>
        )}
      />
    ),
  },
  {
    n: 'Live issues', d: 8500,
    cap: 'Live issues are followed as events — like a cyclone landfall or a Deputy CM district tour — as they unfold, hour by hour.',
    render: () => (
      <div className="w-full max-w-[1040px]">
        <Kinetic size="text-5xl" lines={['Live issues, <em>as they unfold.</em>']} />
        <div className="mt-6 grid grid-cols-2 gap-4">
          {[['Cyclone landfall', 'Relief and restoration · Kakinada, Konaseema', [20, 34, 48, 75, 96]], ['Deputy CM tour', 'Village visits · Pithapuram', [12, 18, 30, 44, 58]]].map(([t, s, bars], i) => (
            <div key={t} className="kpw-card p-6 kpw-a" style={d(0.6 + i * 0.5)}>
              <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-rose-400" style={{ animation: 'kpwPulse 1.4s infinite' }} /><span className="text-xs uppercase tracking-wider text-white/60">Live event</span></div>
              <div className="mt-2 text-3xl font-bold">{t}</div>
              <div className="text-white/65">{s}</div>
              <div className="mt-5 flex items-end gap-2 h-28">
                {bars.map((h, j) => (
                  <div key={j} className="flex-1 rounded-t" style={{ '--h': `${h}%`, height: 0, background: j === bars.length - 1 ? SAFFRON : 'rgba(255,255,255,.35)', animation: 'kpwBar .8s ease forwards', animationDelay: `${1.6 + i * 0.5 + j * 0.15}s` }} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    n: 'Compare', d: 8500,
    cap: 'Put any two constituencies or leaders side by side — their mood, their issues, and how it is moving — to see who is gaining ground.',
    render: () => {
      const side = (title, tone, pos, neg, issues, at) => (
        <div className="kpw-card p-6 kpw-a" style={d(at)}>
          <div className="text-xs uppercase tracking-wider text-white/55">{tone}</div>
          <div className="text-2xl font-bold">{title}</div>
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-3"><span className="w-24 text-white/60">Supportive</span><Bar w={pos} at={at + 0.6} color="#22c55e" /><span className="w-12 text-right tabular-nums">{pos}%</span></div>
            <div className="flex items-center gap-3"><span className="w-24 text-white/60">Opposing</span><Bar w={neg} at={at + 0.8} color="#f43f5e" /><span className="w-12 text-right tabular-nums">{neg}%</span></div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">{issues.map((x, i) => <Chip key={x} at={at + 1.2 + i * 0.2}>{x}</Chip>)}</div>
        </div>
      );
      return (
        <div className="w-full max-w-[1040px]">
          <Kinetic size="text-5xl" lines={['Side by side. <em>Who is gaining?</em>']} />
          <div className="mt-6 grid grid-cols-2 gap-4 items-start">
            {side('Seat A', 'Ruling party seat', 62, 24, ['Water Supply', 'Roads'], 0.8)}
            {side('Seat B', 'Opposition seat', 39, 47, ['Corruption', 'Jobs'], 1.4)}
          </div>
        </div>
      );
    },
  },
  {
    n: 'State to booth', d: 8500,
    cap: 'From the whole state down to the polling booth — 175 constituencies, with booth-level voter data for the seats that matter most.',
    render: () => {
      const dots = Array.from({ length: 126 });
      return (
        <Split
          left={(
            <div>
              <Kinetic lines={['From the state', 'to the <em>booth.</em>']} />
              <div className="mt-6 grid grid-cols-3 gap-3">
                {[[175, 'constituencies'], [28, 'districts'], [260, 'booths per seat']].map(([v, l], i) => (
                  <div key={l} className="kpw-card p-4 kpw-a" style={d(1.4 + i * 0.3)}>
                    <div className="text-3xl font-bold tabular-nums"><CountUp to={v} at={1.6 + i * 0.3} /></div>
                    <div className="text-xs text-white/60 leading-tight">{l}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          right={(
            <div className="kpw-card p-6">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-white/60"><MapIcon className="h-4 w-4" /> Constituency pulse</div>
              <div className="mt-4 grid gap-2" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
                {dots.map((_, i) => {
                  const c = i % 7 === 0 ? '#f43f5e' : i % 3 === 0 ? SAFFRON : '#22c55e';
                  return <span key={i} className="aspect-square rounded-full" style={{ background: c, opacity: 0.15, animation: 'kpwDot .5s ease forwards', animationDelay: `${0.4 + (i % 14) * 0.08 + Math.floor(i / 14) * 0.12}s` }} />;
                })}
              </div>
              <div className="mt-4 flex gap-4 text-sm text-white/65">
                <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />Calm</span>
                <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: SAFFRON }} />Watch</span>
                <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#f43f5e]" />Act</span>
              </div>
            </div>
          )}
        />
      );
    },
  },
  {
    n: 'Reports & campaigns', d: 8500,
    cap: 'Daily briefs and leader reports export as PDF in one click, and AI campaign ideas come straight from what people are saying.',
    render: () => (
      <Split
        left={(
          <div className="relative h-[380px]">
            {[['Daily brief · CM', -8], ['Leader report', 2], ['Issue report', 10]].map(([t, r], i) => (
              <div key={t} className="absolute left-10 top-6 w-[300px] h-[340px] rounded-xl bg-white text-slate-800 shadow-2xl p-5"
                style={{ '--r': `${r}deg`, opacity: 0, animation: 'kpwFan .8s ease forwards', animationDelay: `${0.4 + i * 0.35}s`, zIndex: i }}>
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-green-800"><FileText className="h-4 w-4" />{t}</div>
                <div className="mt-3 h-3 w-40 rounded bg-slate-200" /><div className="mt-2 h-3 w-52 rounded bg-slate-200" />
                <div className="mt-5 flex items-end gap-1.5 h-24">{[40, 70, 55, 85, 60].map((h, j) => <div key={j} className="flex-1 rounded-t" style={{ height: `${h}%`, background: j === 3 ? SAFFRON : '#16a34a' }} />)}</div>
                <div className="mt-4 space-y-1.5">{[90, 75, 82].map((w, j) => <div key={j} className="h-2.5 rounded bg-slate-100" style={{ width: `${w}%` }} />)}</div>
              </div>
            ))}
            <div className="kpw-pop absolute left-[250px] top-[300px] z-10 inline-flex items-center gap-2 rounded-full px-4 py-2 font-semibold text-white" style={{ ...d(1.8), background: GREEN }}><Download className="h-4 w-4" />Export PDF</div>
          </div>
        )}
        right={(
          <div>
            <Kinetic size="text-5xl" lines={['Reports in one click.', '<em>Campaigns</em> from the ground.']} />
            <div className="mt-6 space-y-2">
              {['Answer the road complaints village by village', 'Put the Palle Panduga works on record', 'Explain the stand in Telugu'].map((t, i) => (
                <div key={t} className="kpw-card px-4 py-3 kpw-sl flex items-center gap-3 text-lg" style={d(2.2 + i * 0.4)}><Sparkles className="h-5 w-5 text-orange-300" />{t}</div>
              ))}
            </div>
          </div>
        )}
      />
    ),
  },
  {
    n: 'One verdict', d: 7500,
    cap: 'One verdict per post, the same on every page — and every figure opens the exact posts behind it.',
    render: () => (
      <div className="w-full max-w-[1000px] text-center">
        <Kinetic lines={['One verdict.', '<em>Every page.</em>']} />
        <div className="mt-8 grid grid-cols-4 gap-3">
          {[['Intelligence Brief', Gauge], ['Mentions', MessageSquare], ['Alerts', Bell], ['Geo Intel', MapIcon]].map(([l, Icon], i) => (
            <div key={l} className="kpw-card p-5 kpw-pop" style={d(1.4 + i * 0.3)}>
              <Icon className="h-7 w-7 mx-auto text-white/80" />
              <div className="mt-2 text-white/75">{l}</div>
              <div className="mt-3"><Chip tone="red" at={2.8 + i * 0.15} icon={Shield}>Opposing · 37%</Chip></div>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    n: 'JSP Political Watch', d: 8000,
    cap: `${BRAND.appName}. Every voice in Andhra Pradesh, one verdict, always on record.`,
    render: ({ onReplay, onSignIn, full }) => (
      <div className="text-center w-full max-w-[1000px]">
        <div className="kpw-pop mx-auto h-28 w-28 rounded-full p-[4px]" style={{ ...d(0.2), background: RING }}>
          <div className="h-full w-full rounded-full overflow-hidden"><PortraitImg src={PARTY_HERO.src} alt={PARTY_HERO.alt} className="h-full w-full object-cover" /></div>
        </div>
        <div className="kpw-a mt-6 font-heading font-extrabold text-5xl tracking-wide uppercase" style={d(0.6)}>{BRAND.appName}</div>
        <div className="kpw-a mt-2 text-sm tracking-[0.3em] uppercase text-white/60" style={d(1.0)}>{BRAND.partyName} · {BRAND.stateName}</div>
        <div className="kpw-a mt-4 text-xl text-white/85" style={d(1.4)}>Every voice in Andhra Pradesh. One verdict. <span className="text-orange-300">Always on record.</span></div>
        {/* Replay / Sign in only in full screen — inline, the form is right next to the film. */}
        {full && (
          <div className="kpw-a mt-8 flex justify-center gap-3" style={d(2.2)}>
            <button type="button" onClick={onReplay} className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 bg-white/10 ring-1 ring-white/25 hover:bg-white/15"><RotateCcw className="h-4 w-4" />Replay</button>
            <button type="button" onClick={onSignIn} className="inline-flex items-center gap-2 rounded-full px-6 py-2.5 font-semibold text-white" style={{ background: `linear-gradient(90deg, ${GREEN}, ${SAFFRON})` }}><LogIn className="h-4 w-4" />Sign in</button>
          </div>
        )}
      </div>
    ),
  },
];

const TOTAL = SCENES.reduce((a, s) => a + s.d, 0);
export const FILM_LENGTH = TOTAL;
const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const STAGE_W = 1120;
const STAGE_H = 630;

const pickVoice = () => {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const vs = window.speechSynthesis.getVoices();
  const score = (v) => (/natural|neural/i.test(v.name) ? 6 : 0) + (/google/i.test(v.name) ? 4 : 0)
    + (/en[-_]IN/i.test(v.lang) ? 3 : 0) + (/en[-_](GB|US)/i.test(v.lang) ? 1 : 0) - (/desktop|espeak/i.test(v.name) ? 3 : 0);
  return [...vs].filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] || null;
};
const SPEECH_TAIL_MS = 350;   // breath after the sentence before the next slide
const VOICE_MIN_MS = 4500;    // with sound: the slide's animation has landed by now
// how long a scene must stay up: its reading time when muted, only the
// animation minimum with sound (the voice decides the rest)
const minFor = (sceneIdx, isMuted) => (isMuted ? SCENES[sceneIdx].d : Math.min(SCENES[sceneIdx].d, VOICE_MIN_MS));

const LoginDemoFilm = ({ onSignIn }) => {
  const [k, setK] = useState(0);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [scale, setScale] = useState(0.5);
  const [isFull, setIsFull] = useState(false);
  const boxRef = useRef(null);
  const viewRef = useRef(null);
  const timer = useRef(null);
  const remaining = useRef(SCENES[0].d);
  const startedAt = useRef(0);
  const doneBefore = useRef(0);   // ms of this scene played before the last (re)start
  const timerDone = useRef(false);
  const speechDone = useRef(true);
  const kRef = useRef(0); kRef.current = k;
  const mutedRef = useRef(true); mutedRef.current = muted;
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

  const sceneStart = useMemo(() => SCENES.slice(0, k).reduce((a, s) => a + s.d, 0), [k]);

  useEffect(() => {
    const el = viewRef.current; if (!el) return undefined;
    const fit = () => setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [isFull]);

  const next = useCallback(() => {
    clearTimeout(timer.current);
    setK((x) => (x + 1) % SCENES.length);
    setRun((r) => r + 1);
  }, []);
  const maybeAdvance = useCallback(() => { if (timerDone.current && speechDone.current) next(); }, [next]);

  /*
   * Chrome cancels the NEXT utterance too if speak() follows cancel() in the
   * same tick, and reports it as ended/'interrupted' — which advanced the
   * slide while the voice was cut off. So: cancel, wait a beat, then speak;
   * ignore the 'interrupted'/'canceled' errors our own cancel causes; and a
   * safety timeout (from the word count) so a lost onend can never freeze
   * the film.
   */
  const speakTimer = useRef(null);
  const safety = useRef(null);
  const speak = useCallback((text) => {
    clearTimeout(speakTimer.current); clearTimeout(safety.current);
    if (!synth) { speechDone.current = true; return; }
    synth.cancel();
    if (mutedRef.current || !text) { speechDone.current = true; return; }
    speechDone.current = false;
    const scene = kRef.current;
    const done = () => {
      if (kRef.current !== scene || speechDone.current) return;
      clearTimeout(safety.current);
      setTimeout(() => { if (kRef.current === scene) { speechDone.current = true; maybeAdvance(); } }, SPEECH_TAIL_MS);
    };
    speakTimer.current = setTimeout(() => {
      if (kRef.current !== scene || mutedRef.current) return;
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = 0.95; u.pitch = 1; u.volume = 1;
      u.onend = done;
      u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') done(); };
      synth.speak(u);
      const words = text.split(/\s+/).length;
      safety.current = setTimeout(done, 2500 + words * 520);
    }, 150);
  }, [synth, maybeAdvance]);

  // ms of the current scene played so far (pauses excluded)
  const inScene = () => doneBefore.current + (startedAt.current ? performance.now() - startedAt.current : 0);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    startedAt.current = performance.now();
    timer.current = setTimeout(() => { timerDone.current = true; maybeAdvance(); }, Math.max(0, remaining.current));
  }, [maybeAdvance]);

  useEffect(() => {
    remaining.current = minFor(k, mutedRef.current);
    doneBefore.current = 0; startedAt.current = 0;
    timerDone.current = false;
    if (!paused) schedule();
    speak(SCENES[k].cap);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, run]);

  useEffect(() => {
    const t = setInterval(() => {
      if (paused) return;
      setElapsed(sceneStart + Math.min(SCENES[k].d, Math.max(0, inScene())));
    }, 200);
    return () => clearInterval(t);
  }, [paused, k, sceneStart]);

  const togglePause = useCallback(() => {
    if (paused) {
      setPaused(false); schedule(); if (synth) synth.resume();
    } else {
      clearTimeout(timer.current);
      const ran = performance.now() - startedAt.current;
      remaining.current = Math.max(0, remaining.current - ran);
      doneBefore.current += ran; startedAt.current = 0;
      setPaused(true); if (synth) synth.pause();
    }
  }, [paused, schedule, synth]);

  const jump = useCallback((to) => {
    clearTimeout(speakTimer.current); clearTimeout(safety.current);
    if (synth) synth.cancel();
    setPaused(false);
    setK(((to % SCENES.length) + SCENES.length) % SCENES.length);
    setRun((r) => r + 1);
  }, [synth]);

  const toggleMute = useCallback(() => {
    const m = !muted;
    setMuted(m); mutedRef.current = m;
    if (!paused) {
      const played = inScene();
      clearTimeout(timer.current);
      doneBefore.current = played;
      remaining.current = Math.max(0, minFor(kRef.current, m) - played);
      timerDone.current = false;
      schedule();
    }
    if (m) { clearTimeout(speakTimer.current); clearTimeout(safety.current); if (synth) synth.cancel(); speechDone.current = true; maybeAdvance(); } else { speak(SCENES[kRef.current].cap); }
  }, [muted, paused, synth, speak, maybeAdvance, schedule]);

  const toggleFull = useCallback(() => {
    const el = boxRef.current; if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.();
  }, []);
  useEffect(() => {
    const on = () => {
      const full = document.fullscreenElement === boxRef.current;
      setIsFull(full);
      // Leaving full screen while paused would strand the film with no play button.
      if (!full && paused) togglePause();
    };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, [paused, togglePause]);

  useEffect(() => {
    if (!isFull) return undefined;
    const onKey = (e) => {
      if (e.key === ' ') { e.preventDefault(); togglePause(); }
      else if (e.key === 'ArrowRight') jump(k + 1);
      else if (e.key === 'ArrowLeft') jump(k - 1);
      else if (e.key.toLowerCase() === 'm') toggleMute();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFull, togglePause, jump, toggleMute, k]);

  useEffect(() => {
    if (synth) synth.onvoiceschanged = () => {};
    return () => { clearTimeout(timer.current); if (synth) synth.cancel(); };
  }, [synth]);

  const S = SCENES[k];
  const sceneMs = elapsed - sceneStart;
  const signIn = () => { if (document.fullscreenElement) document.exitFullscreen?.(); onSignIn?.(); };
  const btn = 'grid place-items-center h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20';

  return (
    <div ref={boxRef} className={`kpw-film ${paused ? 'paused' : ''} h-full w-full`} aria-label={`${BRAND.appName} — how it works`}>
      <style>{CSS}</style>

      {/* scaled 16:9 stage — the whole area inline, above the player in full screen */}
      <div ref={viewRef} className={`absolute inset-x-0 z-[1] overflow-hidden ${isFull ? 'bottom-[64px] top-[52px]' : 'top-0 bottom-0'}`}>
        <div className="absolute left-1/2 top-1/2" style={{ width: STAGE_W, height: STAGE_H, transform: `translate(-50%,-50%) scale(${scale})`, transformOrigin: 'center' }}>
          <div key={`${k}-${run}`} className="absolute inset-x-0 top-0 bottom-[120px] flex items-center justify-center px-10">
            {S.render({ onReplay: () => jump(0), onSignIn: signIn, full: isFull })}
          </div>
          <div className="absolute inset-x-0 bottom-5 flex justify-center px-10">
            <div key={`cap-${k}-${run}`} className="kpw-a max-w-[960px] rounded-xl bg-black/45 px-6 py-3 text-center text-[21px] leading-snug" style={d(0.2)}>
              {S.cap}
            </div>
          </div>
        </div>
      </div>

      {isFull ? (
        <>
          <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-3 px-5 h-[52px]">
            <span className="text-[10px] font-bold tracking-[0.35em] uppercase text-white/80">{BRAND.partyShort} · {BRAND.stateName}</span>
            <span className="text-[10px] font-mono tracking-[0.2em] uppercase text-white/50">How it works · {S.n}</span>
            <span className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider bg-white/10 text-white/60">Illustrative data</span>
          </div>
          <div className="absolute inset-x-0 bottom-0 z-10 flex items-center gap-2.5 px-5 h-[64px]">
            <button type="button" onClick={() => jump(k - 1)} title="Previous (←)" className={btn}><SkipBack className="h-4 w-4" /></button>
            <button type="button" onClick={togglePause} title="Play / pause (Space)" className={btn}>{paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
            <button type="button" onClick={() => jump(k + 1)} title="Next (→)" className={btn}><SkipForward className="h-4 w-4" /></button>
            <div className="flex-1 flex gap-1 mx-1">
              {SCENES.map((s, i) => (
                <button type="button" key={s.n} title={s.n} onClick={() => jump(i)} className="h-1.5 rounded-full bg-white/15 overflow-hidden" style={{ flex: s.d }}>
                  <span className="block h-full rounded-full" style={{ background: SAFFRON, width: i < k ? '100%' : i === k ? `${Math.max(0, Math.min(100, (sceneMs / s.d) * 100))}%` : '0%' }} />
                </button>
              ))}
            </div>
            <span className="text-xs tabular-nums text-white/60 w-[86px] text-right">{fmt(elapsed)} / {fmt(TOTAL)}</span>
            <button type="button" onClick={toggleMute} title="Sound (M)" className={muted ? 'inline-flex items-center gap-1.5 h-9 rounded-lg px-2.5 bg-[#E11D2A] hover:bg-[#C8102E]' : btn}>
              {muted ? <><VolumeX className="h-4 w-4" /><span className="text-xs font-semibold">Sound</span></> : <Volume2 className="h-4 w-4" />}
            </button>
            <button type="button" onClick={toggleFull} title="Exit full screen (Esc)" className={btn}><Minimize2 className="h-4 w-4" /></button>
          </div>
        </>
      ) : (
        <>
          {/* minimised: no player — only Sound, plus a small full-screen icon */}
          <div className="absolute right-4 bottom-4 z-10 flex items-center gap-2">
            <button type="button" onClick={toggleMute} title={muted ? 'Turn on narration' : 'Mute'}
              className={`inline-flex items-center gap-1.5 h-9 rounded-full px-3.5 backdrop-blur ${muted ? 'bg-[#E11D2A] hover:bg-[#C8102E]' : 'bg-black/40 hover:bg-black/55'}`}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              <span className="text-xs font-semibold">{muted ? 'Sound' : 'Sound on'}</span>
            </button>
            <button type="button" onClick={toggleFull} title="Full screen" className="grid place-items-center h-9 w-9 rounded-full bg-black/40 hover:bg-black/55 backdrop-blur">
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
          <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/10">
            <div className="h-full" style={{ background: SAFFRON, width: `${(elapsed / TOTAL) * 100}%`, transition: 'width .2s linear' }} />
          </div>
        </>
      )}
    </div>
  );
};

export default LoginDemoFilm;
