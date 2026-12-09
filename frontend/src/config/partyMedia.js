/**
 * JSP Political Watch — branding and media catalogue for the client: the Jana
 * Sena Party (JSP) and its president Pawan Kalyan, Deputy Chief Minister of
 * Andhra Pradesh in the NDA coalition government led by Chief Minister
 * N. Chandrababu Naidu (TDP) since 12 June 2024.
 *
 * ── THE PRODUCT NAME AND THE CLIENT NAME ARE SEPARATE ───────────────
 * JSP Political Watch is the platform. Jana Sena and Pawan Kalyan are who this
 * instance watches over. The title bar, splash, navbar and login masthead say
 * JSP Political Watch; the party and its leader appear as the subject of the
 * monitoring.
 *
 * The client is a COALITION PARTNER in government. The TDP and the BJP are
 * allies (side 'ours'); the YSRCP and the Congress are the opposition. The
 * brief and relevance filter focus on Pawan Kalyan and Jana Sena, not on the
 * Chief Minister.
 *
 * ── IMAGES ARE LOCAL, NOT REMOTE ────────────────────────────────────
 * Every image below is a path under /public, supplied with the deployment.
 * Nothing here reaches out to a third-party host on page load.
 *
 * FILES IN /public (until supplied the UI shows a neutral placeholder,
 * it does not break):
 *   /cm-portrait.jpg        — Pawan Kalyan (file name kept for the shared UI)
 *   /leader-portrait-2.jpg  — Nadendla Manohar
 *   /party-logo.png         — Jana Sena star mark (original drawing), navbar and og:image
 *   /state-1.jpg … /state-4.jpg — Andhra Pradesh imagery for the login collage
 *   /party-logos/{jsp,tdp,bjp,ysrcp,inc,ind}.png — marks for PARTY_DIRECTORY
 *
 * Re-branding for another client means editing this file, public/index.html,
 * and the data files in src/data — no page code needs to change.
 */

/* ─── App / client identity ─────────────────────────────────────── */
export const BRAND = {
  appName: 'JSP Political Watch',
  appShortName: 'JSP Watch',
  /** What the name stands for — used wherever there is room to expand it. */
  appFullName: 'Social Analytics, Network Knowledge & Engagement Trends',
  tagline: 'Social Analytics, Network Knowledge & Engagement Trends',
  partyName: 'Jana Sena Party',
  partyShort: 'JSP',
  partyUnit: 'Jana Sena Party',
  stateName: 'Andhra Pradesh',
  leaderName: 'Pawan Kalyan',
  leaderTitle: 'Deputy Chief Minister of Andhra Pradesh',
  leaderRole: 'Deputy Chief Minister',
  constituencyCount: 175,
  lokSabhaCount: 25,
};

/* ─── Portraits of the client leadership ─────────────────────────── */
export const PARTY_PORTRAITS = [
  {
    id: 'portrait-primary',
    src: '/cm-portrait.jpg',
    alt: 'Pawan Kalyan — Deputy Chief Minister of Andhra Pradesh and Jana Sena president',
    caption: 'Deputy Chief Minister · Pithapuram',
  },
  {
    // id kept as 'portrait-party-president': StateMap maps it to the secondary
    // client target (bsk_son = Nadendla Manohar in this deployment).
    id: 'portrait-party-president',
    src: '/leader-portrait-2.jpg',
    alt: 'Nadendla Manohar — Jana Sena Political Affairs Committee chairman',
    caption: 'Minister · Tenali',
  },
];

/* The "hero" image used across the app (login, header, dashboard avatar). */
export const PARTY_HERO = PARTY_PORTRAITS[0];

/* ─── Andhra Pradesh imagery ─────────────────────────────────────── */
export const STATE_GALLERY = [
  { id: 'ap-prakasam-barrage', src: '/state-1.jpg', alt: 'Prakasam Barrage and Indrakeeladri on the Krishna river', caption: 'Prakasam Barrage · Vijayawada' },
  { id: 'ap-tirumala',         src: '/state-2.jpg', alt: 'Tirumala Venkateswara Temple',                            caption: 'Tirumala · Tirupati' },
  { id: 'ap-visakhapatnam',    src: '/state-3.jpg', alt: 'Ramakrishna Mission Beach, Visakhapatnam',                caption: 'RK Beach · Visakhapatnam' },
  { id: 'ap-godavari',         src: '/state-4.jpg', alt: 'Godavari arch bridge at Rajamahendravaram',               caption: 'Godavari · Rajamahendravaram' },
];

/* ─── Party visual marks ─────────────────────────────────────────── */
export const PARTY_MARK = {
  flag: '/party-flag.jpg',
  logo: '/party-logo.png',
};

/* ─── Parties in the Andhra Pradesh contest ──────────────────────────
 * Colours match src/config/partyColors.js. `side` is relative to the client:
 * 'ours' for Jana Sena and its NDA coalition partners (TDP, BJP),
 * 'opposition' for the YSRCP, the Congress and the rest.
 */
export const PARTY_DIRECTORY = [
  { code: 'JSP',   id: 'jsp',   name: 'Jana Sena Party',                     short: 'Jana Sena', side: 'ours',       color: '#E11D2A', logo: '/party-logos/jsp.png',   symbol: 'Glass Tumbler', x: '@JanaSenaParty' },
  { code: 'TDP',   id: 'tdp',   name: 'Telugu Desam Party',                  short: 'TDP',       side: 'ours',       color: '#EAB308', logo: '/party-logos/tdp.png',   symbol: 'Bicycle',       x: '@JaiTDP', note: 'Coalition partner; leads the NDA government' },
  { code: 'BJP',   id: 'bjp',   name: 'Bharatiya Janata Party',              short: 'BJP',       side: 'ours',       color: '#F97316', logo: '/party-logos/bjp.png',   symbol: 'Lotus',         x: '@BJP4Andhra', note: 'Coalition partner' },
  { code: 'YSRCP', id: 'ysrcp', name: 'YSR Congress Party',                  short: 'YSRCP',     side: 'opposition', color: '#1D4ED8', logo: '/party-logos/ysrcp.png', symbol: 'Ceiling Fan',   x: '@YSRCParty' },
  { code: 'INC',   id: 'inc',   name: 'Indian National Congress',            short: 'Congress',  side: 'opposition', color: '#0EA5E9', logo: '/party-logos/inc.png',   symbol: 'Hand',          x: '@INC_Andhra' },
  { code: 'IND',   id: 'ind',   name: 'Independent',                         short: 'IND',       side: 'opposition', color: '#64748B', logo: '/party-logos/ind.png',   symbol: '',              x: '' },
];

/* ─── Local fallback served from /public ─────────────────────────── */
export const LOCAL_FALLBACK = '/cm-portrait.jpg';
export const LOCAL_LOGO = '/party-logo.png';

/* ─── Key constituencies for the client ──────────────────────────────
 * District names match backend/src/data/state_voter_profiles.json (the
 * 28-district map in force since 1 January 2026).
 */
export const KEY_CONSTITUENCIES = [
  { name: 'Pithapuram',  district: 'Kakinada' },       // Deputy CM Pawan Kalyan (JSP)
  { name: 'Tenali',      district: 'Guntur' },         // Minister Nadendla Manohar (JSP)
  { name: 'Nidadavole',  district: 'East Godavari' },  // Minister Kandula Durgesh (JSP)
  { name: 'Kuppam',      district: 'Chittoor' },       // CM N. Chandrababu Naidu (TDP, ally)
  { name: 'Mangalagiri', district: 'Guntur' },         // Minister Nara Lokesh (TDP, ally)
  { name: 'Pulivendla',  district: 'Kadapa' },         // Y. S. Jagan Mohan Reddy (YSRCP)
];

/* ─── Talking points Jana Sena champions (AI summary / dashboard) ── */
export const FOCUS_TOPICS = [
  'Panchayat Raj and rural development — Palle Panduga village works',
  'Rural water supply and Jal Jeevan Mission',
  'Forests, environment and the Seshachalam red sanders crackdown',
  'Super Six welfare delivery — Talliki Vandanam, Deepam-2, Stree Shakti',
  'Pithapuram constituency development',
  'Jobs, Mega DSC and youth employment',
  'Kapu and backward class welfare',
  'Law and order and women’s safety',
  'Amaravati capital and Polavaram project',
  'Coalition unity — Jana Sena, TDP and BJP',
];
