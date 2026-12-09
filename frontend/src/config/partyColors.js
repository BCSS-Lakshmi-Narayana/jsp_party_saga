/**
 * Party palette for Andhra Pradesh — the single source for every party colour
 * in the UI (maps, badges, dots, comparison cards). Keys are the party codes
 * used in src/data/stateMLAs.js and the backend roster.
 *
 * The client is the Jana Sena Party, so JSP leads every legend, followed by
 * its NDA coalition partners (TDP, BJP) and then the opposition YSRCP.
 * JSP is red (its flag), TDP yellow, BJP saffron, YSRCP blue and INC sky blue.
 * CPI, CPI(M) and BSP get distinct hues for readability; they are UI choices,
 * not official party colours. YSRCP is also keyed 'YCP' and 'YSRC', and
 * CPI(M) as 'CPM', so partyStyle() resolves the common spellings.
 */
const YSRCP_STYLE = { hex: '#1D4ED8', soft: '#DBEAFE', text: '#1E3A8A', ring: '#3B82F6', grad: 'from-blue-600 to-blue-800', badge: 'bg-blue-100 text-blue-800 border-blue-300', dot: 'bg-blue-700' };
const CPM_STYLE = { hex: '#B91C1C', soft: '#FEE2E2', text: '#7F1D1D', ring: '#EF4444', grad: 'from-red-700 to-red-900', badge: 'bg-rose-100 text-rose-900 border-rose-300', dot: 'bg-red-800' };

export const PARTY_PALETTE = {
  JSP:    { hex: '#E11D2A', soft: '#FEE2E2', text: '#991B1B', ring: '#F87171', grad: 'from-red-500 to-red-700', badge: 'bg-red-100 text-red-700 border-red-300', dot: 'bg-red-600' },
  TDP:    { hex: '#EAB308', soft: '#FEF9C3', text: '#854D0E', ring: '#FACC15', grad: 'from-yellow-400 to-yellow-600', badge: 'bg-yellow-100 text-yellow-800 border-yellow-300', dot: 'bg-yellow-500' },
  BJP:    { hex: '#F97316', soft: '#FFEDD5', text: '#9A3412', ring: '#FB923C', grad: 'from-orange-400 to-orange-600', badge: 'bg-orange-100 text-orange-700 border-orange-300', dot: 'bg-orange-500' },
  YSRCP:  YSRCP_STYLE,
  YCP:    YSRCP_STYLE,
  YSRC:   YSRCP_STYLE,
  INC:    { hex: '#0EA5E9', soft: '#E0F2FE', text: '#075985', ring: '#38BDF8', grad: 'from-sky-400 to-sky-600', badge: 'bg-sky-100 text-sky-700 border-sky-300', dot: 'bg-sky-500' },
  CPI:    { hex: '#DB2777', soft: '#FCE7F3', text: '#9D174D', ring: '#EC4899', grad: 'from-pink-500 to-pink-700', badge: 'bg-pink-100 text-pink-700 border-pink-300', dot: 'bg-pink-600' },
  'CPI(M)': CPM_STYLE,
  CPM:    CPM_STYLE,
  BSP:    { hex: '#4F46E5', soft: '#E0E7FF', text: '#3730A3', ring: '#6366F1', grad: 'from-indigo-500 to-indigo-700', badge: 'bg-indigo-100 text-indigo-700 border-indigo-300', dot: 'bg-indigo-600' },
  IND:    { hex: '#64748B', soft: '#F1F5F9', text: '#334155', ring: '#94A3B8', grad: 'from-slate-400 to-slate-600', badge: 'bg-slate-100 text-slate-700 border-slate-300', dot: 'bg-slate-500' },
  VACANT: { hex: '#D4D4D8', soft: '#F4F4F5', text: '#52525B', ring: '#A1A1AA', grad: 'from-zinc-300 to-zinc-400', badge: 'bg-zinc-100 text-zinc-500 border-zinc-300 border-dashed', dot: 'bg-zinc-300' },
};

export const DEFAULT_PARTY_STYLE = PARTY_PALETTE.IND;

/* Legend / tab order: the client first, then its coalition partners, then
 * the opposition. 2024 assembly result: TDP 135 · JSP 21 · BJP 8 · YSRCP 11.
 * INC, the Left, BSP, IND and VACANT are left out of the legend but
 * PARTY_PALETTE still carries every code so partyStyle() keeps working
 * wherever they appear in data. */
export const PARTY_ORDER = ['JSP', 'TDP', 'BJP', 'YSRCP'];

export const PARTY_FULL_NAMES = {
  JSP: 'Jana Sena Party',
  TDP: 'Telugu Desam Party',
  BJP: 'Bharatiya Janata Party',
  YSRCP: 'YSR Congress Party',
  YCP: 'YSR Congress Party',
  YSRC: 'YSR Congress Party',
  INC: 'Indian National Congress',
  CPI: 'Communist Party of India',
  'CPI(M)': 'Communist Party of India (Marxist)',
  CPM: 'Communist Party of India (Marxist)',
  BSP: 'Bahujan Samaj Party',
  IND: 'Independent',
  VACANT: 'Vacant seat',
};

export const partyStyle = (party) =>
  PARTY_PALETTE[String(party || '').trim().toUpperCase()] || DEFAULT_PARTY_STYLE;
