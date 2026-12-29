/**
 * Seats whose name is also an everyday word: "undi" / "ఉండి" (Telugu "is", "being"),
 * "kavali" (Telugu "want") and "done" (English; also a spelling of Dhone). Such a word is a place only when a seat or
 * place word follows it ("Undi MLA", "ఉండి నియోజకవర్గం", "ఉండిలో").
 */
const EVERYDAY = new Set(['undi', 'ఉండి', 'kavali', 'కావలి', 'done']);
const PLACE_WORD = /^(?:లో(?![\u0C00-\u0C7F])|\s*(?:mla|mandal|constituency|assembly|segment|town|village|niyojakavarga\w*|ఎమ్మెల్యే|నియోజకవర్గ|మండల|గ్రామ|పట్టణ|అసెంబ్లీ))/;

/** May `token` (lower case) be read as a place in `text` (lower case)? True for every ordinary name. */
const isPlaceIn = (text, token) => {
    const word = String(token || '').trim();
    if (!EVERYDAY.has(word)) return true;
    for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
        if (/[a-z0-9\u0C00-\u0C7F]/.test(text[i - 1] || '')) continue;
        if (PLACE_WORD.test(text.slice(i + word.length, i + word.length + 30))) return true;
    }
    return false;
};

module.exports = { isPlaceIn };
