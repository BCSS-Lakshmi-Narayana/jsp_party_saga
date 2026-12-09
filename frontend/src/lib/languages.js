/**
 * Content languages tracked for Andhra Pradesh. Mirrors the backend enums
 * (Keyword/Event: te, en, hi, all; NewsArticle: te, en, hi, unknown).
 *
 * Telugu is the state's official language and the language of most of its
 * press and political posts (often romanised on social media). English is
 * common in official handles and national media; Hindi is kept for national
 * coverage. 'kn' (Kannada) is kept only as a label for rows imported from the
 * Karnataka template. 'hne' (Chhattisgarhi) is kept only as a label so legacy rows
 * imported from the template still render; it is not offered in pickers.
 */
export const LANGUAGE_LABELS = {
  te: 'Telugu',
  kn: 'Kannada',
  en: 'English',
  hi: 'Hindi',
  hne: 'Chhattisgarhi',
  all: 'All',
  unknown: 'Unknown',
};

/* The state's local language: the default wherever a picker concerns it. */
export const LOCAL_LANGUAGE = 'te';

/* Options for keyword / event language pickers, in display order. */
export const KEYWORD_LANGUAGE_OPTIONS = ['te', 'en', 'hi', 'all'].map((value) => ({
  value,
  label: LANGUAGE_LABELS[value],
}));

export const languageLabel = (code) => LANGUAGE_LABELS[code] || LANGUAGE_LABELS.en;

/* Web fonts per script, for on-screen text and PDF export. */
export const SCRIPT_FONTS = {
  te: { family: 'Noto Sans Telugu', file: '/fonts/NotoSansTelugu-Regular.ttf' },
  hi: { family: 'Noto Sans Devanagari', file: '/fonts/NotoSansDevanagari-Regular.ttf' },
};

/* CSS font stack that renders Telugu, Devanagari and Latin. */
export const INDIC_FONT_STACK = '"Noto Sans Telugu", "Noto Sans Devanagari", "Nirmala UI", "Gautami", "Segoe UI", Arial, sans-serif';

/**
 * Google Input Tools code for phonetic typing (romanised → native script).
 * Telugu is the default; Hindi keeps its own tool.
 */
export const transliterationCode = (lang) =>
  ({ te: 'te-t-i0-und', kn: 'kn-t-i0-und', hi: 'hi-t-i0-und', hne: 'hi-t-i0-und' }[lang] || 'te-t-i0-und');
