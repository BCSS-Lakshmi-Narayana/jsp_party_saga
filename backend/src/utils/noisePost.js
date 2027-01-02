/**
 * X posts that carry nothing: only handles, links or emojis, with no quoted post and no politics in the post they answer.
 * Right 424 of 430 times on hand-read posts, and 87 of 88 on a fresh batch (2 Jan 2027). A film-talk rule was
 * tried too and dropped: on the fresh batch it hid 12 real posts out of 103.
 * Because it is not always right, such a post is hidden (is_active: false), never deleted.
 */
// Any sign of politics, government or an attack keeps the post in.
const POLITICS = /jana ?sena|jsp|dcm|deputy|minister|\bmla\b|govt|government|ycp|ysrcp|jagan|tdp|cbn|lokesh|bjp|nda|kootami|panchayat|road|scam|vote|elect|pithapuram|poli?tic|party|package|pk(fail|dcm)|kondal|fail|shame|liar|sanatan|farmer|job|hill|gundu|\bcm\b|leader|stroll|troll|conversion|ambulance|urgent|appeal|help|జనసేన|డిప్యూటీ|మంత్రి|ఎమ్మెల్యే|ప్రభుత్వ|వైసీపీ|వైకాపా|జగన్|టీడీపీ|బాబు|లోకేష్|కూటమి|పంచాయతీ|పంచాయతి|రోడ్|పిఠాపురం|రాజకీయ|పొలిటికల్|ఎన్నిక|గ్రామ|అభివృద్ధి|కార్యకర్త|నాయక|ఉద్యోగ|కొండ|గుండు|పార్టీ|వైయస్|వైఎస్|పెన్షన్|రైతు|సనాతన|పాలన|పదవి|అధికార|మద్యం|అమరావతి/i;

const noHandles = (t) => String(t || '').replace(/https?:\/\/\S+/g, '').replace(/@\w+/g, '');

const isEmptyPost = ({ text, platform, quoted = '', replyTo = '' }) => platform === 'x'
    && !/[\p{L}\p{N}#]/u.test(noHandles(text)) && !String(quoted).trim() && !POLITICS.test(noHandles(replyTo));

module.exports = { isEmptyPost };
