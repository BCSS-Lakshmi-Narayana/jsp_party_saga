/**
 * eventSubjects — puts a new post of an event on the right card of its Narrative Brief.
 *
 * A reviewed event has posts sorted by hand into subjects. A post that came later goes to the subject of the
 * hand-sorted posts it resembles most; a reply nothing resembles follows the other replies under the same post.
 * Measured on the Pithapuram event (2 Jan 2027) with every copy of a post hidden: 80% of the posts it placed were
 * right. A post below the limit is left out of the subjects and shows under general support or criticism.
 */
const LIMIT = 0.1; const NEAREST = 7; const SAME_SIDE = 1.25;

const strip = (t) => String(t || '').replace(/https?:\/\/\S+/g, ' ').replace(/@\w+/g, ' ').toLowerCase();
/** Words, and four-letter pieces of longer words so that Telugu endings do not hide a match. */
const tokens = (t) => (strip(t).match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter((w) => w.length > 1).flatMap((w) => {
    const c = [...w]; const out = [`w:${w}`];
    for (let i = 0; c.length > 4 && i + 4 <= c.length; i += 1) out.push(c.slice(i, i + 4).join(''));
    return out;
});
const countOf = (list) => { const m = new Map(); for (const t of list) m.set(t, (m.get(t) || 0) + 1); return m; };
const winner = (votes) => [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

/** Fills `subject` on the items that have none. `hasCard(key, stance)` tells if that subject has a card for that side. */
const placeBySimilarity = (items, hasCard) => {
    const known = items.filter((x) => x.subject); const open = items.filter((x) => !x.subject);
    if (known.length < 10 || !open.length) return 0;
    const tf = new Map([...known, ...open].map((x) => [x, countOf(tokens(x.text))]));
    const df = new Map(); for (const x of known) for (const t of tf.get(x).keys()) df.set(t, (df.get(t) || 0) + 1);
    const vector = (x) => {
        const v = new Map(); let n = 0;
        for (const [t, f] of tf.get(x)) { const w = (1 + Math.log(f)) * Math.log(1 + known.length / (df.get(t) || 1)) * (t.startsWith('w:') ? 1 : 0.5); v.set(t, w); n += w * w; }
        return { v, n: Math.sqrt(n) || 1 };
    };
    const base = known.map((x) => ({ x, ...vector(x) }));
    let placed = 0;
    for (const x of open) {
        const a = vector(x); const near = [];
        for (const b of base) {
            if (!hasCard(b.x.subject, x.stance)) continue;
            let s = 0; for (const [t, w] of a.v) { const u = b.v.get(t); if (u) s += w * u; }
            const c = (s / (a.n * b.n)) * (b.x.stance === x.stance ? SAME_SIDE : 1);
            if (c >= LIMIT) near.push([c, b.x.subject]);
        }
        const votes = new Map();
        for (const [c, k] of near.sort((p, q) => q[0] - p[0]).slice(0, NEAREST)) votes.set(k, (votes.get(k) || 0) + c * c);
        if (!votes.size && x.parent) for (const y of known) if (y.parent === x.parent && y.stance === x.stance) votes.set(y.subject, (votes.get(y.subject) || 0) + 1);
        const k = winner(votes);
        if (k) { x.subject = k; x.placed = true; placed += 1; }
    }
    return placed;
};

module.exports = { placeBySimilarity };
