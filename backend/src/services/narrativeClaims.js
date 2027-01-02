/**
 * narrativeClaims — what a post SAYS, taken out of the sentence that describes it.
 *
 *   "Dhillon says Punjab needs one plan for jobs."  →  "Punjab needs one plan for jobs"
 *   "BJP promises to make Punjab drug-free."        →  "Make Punjab drug-free"
 *
 * Used for "Message to use" and "Turn it into" in the Narrative Brief, so those lines are
 * always something the party's side really said in the period. Nothing is made up: a sentence
 * that does not fit one of the forms below gives null.
 */
const FORMS = [
    [/\b(?:says?|said|declares?|believes?|insists?|stress(?:es)?|adds|notes|explains?|states|assures?|saying|assuring)(?: that)? (.+)$/i, (m) => m[1]],
    [/\b(?:tells?|reminds?|assures?) (?:[\w'’-]+ ){1,5}?(?:that )(.+)$/i, (m) => m[1]],
    [/\b(?:promises?|pledges?|vows?|resolves?|promising) (?:to )?(?!\S+ (?:traders|farmers|families|youth|people|women|workers|residents)\b)(.+)$/i, (m) => m[1]],
    [/\b(?:calls?|calling) (the [\w'’ -]{3,45}?|[A-Z][\w'’ -]{3,40}?) (?:as )?((?:an?|the) .+)$/, (m) => `${m[1]} is ${m[2]}`],
    [/\b(?:defends?|defending) (the [\w'’ -]{3,45}?) as (.+)$/, (m) => `${m[1]} is ${m[2]}`],
    [/(?<!['’]s |the |their |his |her )\b(?:asks? for|calls? for|seeks?|appeals? for|demands?) (.+)$/i, (m) => m[1]],
    // "Praises the Centre for speeding up works" → "The Centre is speeding up works"
    [/\b(?:thank(?:s|ed)?|credits?|praises?|hails?|lauds?|applauds?) (.{2,40}?) for (?!passing\b|raising\b|ending\b|being\b|winning\b|having\b)([a-z]+ing\b .+)$/i, (m) => `${m[1]} ${/ and /.test(m[1]) ? 'are' : 'is'} ${m[2]}`],
    [/\b(?:thank(?:s|ed)?|credits?|praises?|hails?|lauds?|applauds?) .{2,60}? for (?![a-z]+ing\b)(.+)$/i, (m) => m[1]],
    [/\b(?:promotes?|presents?|describes?|hails?|praises?|highlights?) (the [\w'’ -]{3,45}?|[A-Z][\w'’ -]{3,40}?) as ((?:an?|the|new) .+)$/, (m) => `${m[1]} is ${m[2]}`],
];
/** Not for the party to say: about a rival, a complaint, a forecast by number, or a note about the post itself. */
const NOT_A_MESSAGE = /\bAAP\b|aam aadmi|congress|\bmann\b|\bmann['’]s|kejriwal|sisodia|rahul|rivals?\b|opponents?|opposition|\bfail|attack|\bagainst\b|loot|\bbroke|lawless|blam|expos|\bend(ed)? of\b|khalistan|gangster|\bmock|taunt|\bliar|\blies\b|fake|corrupt|misgovern|crisis|suffer|ruin|destroy|rumou?r|resign|quit|publicity|hashtag|\bwar\b|\bstuck\b|\bseats?\b|vote share|her post|his post|this post|the post|page\b|channel|slogan|video|reel\b|clip\b/i;
/** A clause that only makes sense next to the sentence it came from. */
const HANGING = /^(he|she|they|it|his|her|their|its|this|that|these|those|who|which|and|but|to|of|by|in|on|at|as|with|also|only|not|no|both|him|them|even|being|having|for|after|same|the same|what|how|why|when|if|there|everyone|someone)\b/i;
/** Two actions run together, or a word pointing back at something not shown. */
const UNCLEAR = /\b(?:him|her|them|me|us)\b|\bmeetings?\b|\bpost$|, (?:citing|promoting|tagging|thanking|naming|listing|using|with)\b|passed a resolution|^(?:always|never|now|ever)\b|^[^ ]+ and [^ ]+ is\b|\b(and|while|but|as well as|,) (asks?|backs?|says?|praises?|thanks?|calls?|urges?|shares?|promises?|credits?|supports?|invites?|seeks?|welcomes?|adds?|tells?|claims?|names?|attends?|thanking|praising|saying|calling|asking|urging|crediting|inviting)\b|\b(them|it|this|that|so|him|her|these|those|there|too)$/i;

const claimOf = (line, max = 88) => {
    const t = String(line || '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
    for (const [rx, take] of FORMS) {
        const m = t.match(rx);
        if (!m) continue;
        const c = take(m).replace(/,? (?:an?|the)? ?(?:message|statement|line)$/i, '').replace(/[,;:]$/, '').trim();
        if (c.length < 16 || c.length > max || c.split(' ').length < 4 || HANGING.test(c) || NOT_A_MESSAGE.test(c) || UNCLEAR.test(c) || /…|["“”]/.test(c)) continue;
        // "Promises traders cheap power": the listener is not the subject.
        if (/^(traders|farmers|families|youth|people|women|workers|residents|voters|punjabis)\b/i.test(c) && !/^\S+ (is|are|will|can|must|should|have|want|need|trust|support)\b/i.test(c)) continue;
        return c[0].toUpperCase() + c.slice(1);
    }
    return null;
};

/** Fit to be passed on as it stands: about the party's own work, not about a rival. */
const isClean = (line) => !NOT_A_MESSAGE.test(String(line || ''));

/** A whole statement ("Punjab is ready for change"), not only a subject ("A drug-free Punjab"). */
const isStatement = (c) => /\b(is|are|was|were|will|can|must|should|has|have|needs?|shows?|gives?|gave|makes?|made|stands?|works?|wants?|matches|brings?|spent|get|got|take|make|build|bring)\b/i.test(c);

module.exports = { claimOf, isClean, isStatement };
