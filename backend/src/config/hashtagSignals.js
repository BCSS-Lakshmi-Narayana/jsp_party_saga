/**
 * hashtagSignals
 * ─────────────────────────────────────────────────────────────────────────────
 * Two small jobs, both about hashtags, both deliberately conservative.
 *
 *   1. segmentHashtags()  — split compound hashtags so the existing alias scan
 *                           can see the entity glued inside them.
 *   2. STANCE_HASHTAGS    — the curated few that carry a DIRECTION, not just a
 *                           name.
 *
 * ── 1. WHY SEGMENTATION, AND WHY SO LITTLE OF IT ──
 * The alias scan already catches many hashtags, because it is a substring match:
 * `#PawanKalyanAnna` and `#YSRCPFailedAP` already contain the aliases
 * "pawankalyan" and "ysrcp". Multi-word aliases ("pawan kalyan", "jana sena")
 * need the space that segmentation below restores.
 *
 * What fails is a SHORT alias glued to a preceding word. Aliases of 4 characters
 * or fewer require a non-word boundary (so "inc" does not match "including"), and
 * in `#AndhraTrustsTDP` the "tdp" is preceded by "s" — no boundary, no match.
 * Splitting on case transitions turns it into "Andhra Trusts TDP" and the
 * existing rule works.
 *
 * So this adds ONE narrow capability. It does not attempt general word
 * segmentation of `#savevizagsteel` — that needs a dictionary, and guessing
 * word boundaries invents entities that were never mentioned.
 *
 * ── 2. WHY A CURATED LIST FOR STANCE ──
 * `#HitlerChandrababu` names the CM, but the name alone says nothing about
 * direction; `#BabuSuretyMosamGuarantee` ("Babu's surety — guaranteed fraud")
 * is YSRCP's parody of the TDP's own 2024 slogan. The direction lives in the
 * campaign phrase, which cannot be derived from a roster of names.
 *
 * These cannot be generated, only listed, so the list is short and explicit.
 * Anything not on it contributes an entity mention and nothing more.
 *
 * ── THE GUARDS ──
 * • Capped. A stuffed post (one real example carried 12 hashtags) would otherwise
 *   look like it is about everyone.
 * • Advisory only. These signals are exposed on the context for the prompt and
 *   for review; they never overrule what the sentence itself says. A hashtag can
 *   ADD an entity, never outrank the body text.
 */

/**
 * Hashtags carrying a direction, not just a name. `target` is a roster key
 * (politicalEntities.js ids: 'jsp', 'pawan-kalyan', 'tdp', 'n-chandrababu-naidu',
 * 'nara-lokesh', 'ysrcp', 'ys-jagan-mohan-reddy', 'state_government', 'scheme-…').
 * Keys are lower-case; Telugu keys would be kept as written (toLowerCase leaves
 * them unchanged) — none is listed yet, because no Telugu-script campaign tag
 * could be confirmed in use.
 *
 * THE CLIENT IS THE JANA SENA PARTY, a partner in the ruling TDP-led NDA
 * coalition. "Support" on 'jsp' / 'pawan-kalyan' is pro-client; "attack" on
 * them is anti-client. 'tdp', 'n-chandrababu-naidu', 'nara-lokesh' and the
 * coalition government ('state_government', scheme-*) are ALLIES: an attack on
 * them hurts the coalition the client sits in. "Attack" on 'ysrcp' / 'ys-jagan-mohan-reddy'
 * is pro-client in effect.
 *
 * Direction traps, read before adding tags:
 * • "Red Book" is both sides' word: Lokesh's own promise to act against
 *   wrongdoers, and YSRCP's "Red Book constitution" charge of vendetta. Only the
 *   "constitution / rajyangam" form is filed as an attack; bare #RedBook is not
 *   curated.
 * • "Rappa Rappa" began as YSRCP cadre's Pushpa-2 threat line (2025); the
 *   coalition now uses it to attack YSRCP (Naidu, 9 Nov 2026). Not curated:
 *   which side uses it decides.
 * • Scheme tags (#TallikiVandanam, #StreeShakti …) are mostly government
 *   publicity, but beneficiaries and YSRCP also use them to complain about
 *   missed instalments. They are filed as support and stay advisory; the body
 *   decides.
 * • "Dattaputrudu" (Naidu's adopted son) is Jagan's jibe at Pawan Kalyan, but
 *   Sharmila has turned it on Jagan as the BJP's "adopted son" — filed against
 *   Pawan Kalyan, the dominant use; the body decides the rest.
 *
 * Evidence (2026-12-08 research): [seen] = the tag itself was seen in a dated
 * source; [phrase] = the campaign phrase is verified in a source but this exact
 * tag spelling was not seen (X could not be read directly) — check hits and
 * prune. Extend as new campaign tags appear, with an example post URL in the
 * research notes.
 */
const STANCE_HASHTAGS = {
    // ── attacks on the client (anti-JSP / anti-Pawan Kalyan) ──
    packagestar: { target: 'pawan-kalyan', direction: 'attack' },            // [phrase] YSRCP jibe; Telangana Congress, mid-2026 (Telugu360)
    dattaputrudu: { target: 'pawan-kalyan', direction: 'attack' },           // [phrase] Jagan's "adopted son" jibe (m9)
    pithapurampeethadhipathi: { target: 'pawan-kalyan', direction: 'attack' }, // [phrase] YSRCP's Shyamala (ap7am)

    // ── attacks on the coalition government / allies (anti-client in effect) ──
    hitlerchandrababu: { target: 'n-chandrababu-naidu', direction: 'attack' }, // [seen] YSRCP Facebook, Apr 2026 (The News Minute, 15 Apr 2026)
    babusuretymosamguarantee: { target: 'n-chandrababu-naidu', direction: 'attack' }, // [phrase] YSRCP campaign, mid-2025 (Deccan Chronicle)
    mosamguarantee: { target: 'n-chandrababu-naidu', direction: 'attack' },    // [phrase] short form of the same
    supersixflop: { target: 'state_government', direction: 'attack' },      // [phrase] Jagan / Ambati, Sep 2025; Andhra Jyothy headline 21 Nov 2026
    supersixsuperflop: { target: 'state_government', direction: 'attack' }, // [phrase] Sharmila / YSRCP
    fakesupersix: { target: 'state_government', direction: 'attack' },       // [phrase] unconfirmed tag; prune if no hits
    vennupotudinam: { target: 'tdp', direction: 'attack' },                  // [phrase] YSRCP "Betrayal Day", 4 Jun 2025
    twoyearsofbackstabbing: { target: 'tdp', direction: 'attack' },          // [phrase] YSRCP campaign, 4 Jun 2026 (Asianet)
    redbookconstitution: { target: 'nara-lokesh', direction: 'attack' },     // [phrase] YSRCP vs Lokesh (Deccan Chronicle, 2025; Dec 2026)
    redbookrajyangam: { target: 'nara-lokesh', direction: 'attack' },        // [phrase] romanised Telugu form

    // ── support for the coalition government and the client ──
    supersixsuperhit: { target: 'scheme-super-six', direction: 'support' },  // [phrase] coalition rally, 10 Sep 2025
    supersix: { target: 'scheme-super-six', direction: 'support' },
    tallikivandanam: { target: 'scheme-talliki-vandanam', direction: 'support' },
    thallikivandanam: { target: 'scheme-talliki-vandanam', direction: 'support' },
    annadatasukhibhava: { target: 'scheme-annadata-sukhibhava', direction: 'support' },
    streeshakti: { target: 'scheme-stree-shakti', direction: 'support' },
    ntrbharosa: { target: 'scheme-ntr-bharosa', direction: 'support' },
    pallepanduga: { target: 'scheme-palle-panduga', direction: 'support' },  // Pawan Kalyan's rural-works drive (3.0 launched 29 Sep 2026)
    iamwithbabu: { target: 'n-chandrababu-naidu', direction: 'support' },      // [seen] TDP, Oct 2023 (ThePrint)

    // ── attacks on the opposition (pro-client in effect) ──
    helloapbyebyeycp: { target: 'ysrcp', direction: 'attack' },             // [phrase] JSP's "Hello AP, Bye Bye YCP" slogan/song (2023)
    'helloap_byebyeycp': { target: 'ysrcp', direction: 'attack' },
    psychopovalicycleraavali: { target: 'ysrcp', direction: 'attack' },     // [seen] TDP, Oct 2023 (ThePrint)
    apvsjagan: { target: 'ys-jagan-mohan-reddy', direction: 'attack' },                  // [seen] TDP, Oct 2023 (ThePrint)
    psychojagan: { target: 'ys-jagan-mohan-reddy', direction: 'attack' },                // [phrase] TDP staple since 2023; no late-2026 instance found
    goddaliparty: { target: 'ysrcp', direction: 'attack' },                  // [phrase] TDP brand for YSRCP (Hans India, 9 Nov 2026)

    // ── support for the opposition (rival campaign tags) ──
    jaganannaconnects: { target: 'ysrcp', direction: 'support' },           // [seen] YSRCP, 10 Nov 2026 (The South First)
    memanthasiddham: { target: 'ysrcp', direction: 'support' },             // [seen] Jagan, Apr 2024
    whyapneedsjagan: { target: 'ys-jagan-mohan-reddy', direction: 'support' },          // [phrase] YSRCP outreach campaign, 2023 (ThePrint)
};

/** Hard ceiling on hashtags considered, defeating hashtag-stuffing. */
const MAX_HASHTAGS = parseInt(process.env.MAX_HASHTAGS_CONSIDERED || '12', 10);

/** Lookup / de-duplication key: lower-case, zero-width (non-)joiners removed. */
const tagKey = (tag) => String(tag).toLowerCase().replace(/[\u200c\u200d]/g, '');

/**
 * Every hashtag in the post, `#` stripped, in order, capped.
 *
 * CASE IS PRESERVED. Segmentation splits on case transitions, so lowercasing
 * here would destroy the only boundary "#AndhraTrustsTDP" has and silently reduce this
 * module to a no-op. Callers that need a lookup key lowercase at the point of
 * use; de-duplication is case-insensitive so "#BJP" and "#bjp" count once.
 */
const extractHashtags = (text) => {
    const out = [];
    const seen = new Set();
    // \p{L}\p{M}\p{N} keeps Telugu and Devanagari tags whole — Indic vowel signs are
    // separate combining marks and \w alone would cut a tag in half. Telugu
    // also puts a zero-width non-joiner (U+200C, a format character, not a
    // mark) after a word-final virama: "#పవన్<ZWNJ>కళ్యాణ్" would otherwise stop at
    // "పవన్", so ZWNJ/ZWJ are allowed inside a tag.
    const rx = /#([\p{L}\p{M}\p{N}_\u200c\u200d]{2,60})/gu;
    let m;
    while ((m = rx.exec(String(text || ''))) !== null) {
        const tag = m[1];
        const key = tagKey(tag);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(tag);
        if (out.length >= MAX_HASHTAGS) break;
    }
    return out;
};

/**
 * Split compound hashtags on case transitions and separators, and return the
 * pieces as spaced text for the alias scan to read.
 *
 * `#AndhraTrustsTDP` → "Andhra Trusts TDP" → the short alias "tdp" now has a word boundary.
 *
 * Returns '' when nothing splits, so callers can skip a second scan entirely.
 */
const segmentHashtags = (text) => {
    const pieces = [];
    for (const tag of extractHashtags(text)) {
        const split = String(tag)
            // camelCase / PascalCase boundaries, both directions, so "AndhraTrustsTDP"
            // and "TDPAndhra" both break correctly.
            .replace(/([a-z\d])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .replace(/[_\-.]+/g, ' ')
            .trim();
        // Only worth adding when it actually changed — otherwise the plain scan
        // has already seen this exact string.
        if (split && split !== tag) pieces.push(split);
    }
    return pieces.join(' ');
};

/**
 * Curated stance hashtags present in the text.
 * @returns {Array<{tag, target, direction}>}
 */
const findStanceHashtags = (text) => {
    const out = [];
    for (const tag of extractHashtags(text)) {
        const hit = STANCE_HASHTAGS[tagKey(tag)];
        if (hit) out.push({ tag, target: hit.target, direction: hit.direction });
    }
    return out;
};

module.exports = {
    STANCE_HASHTAGS,
    MAX_HASHTAGS,
    extractHashtags,
    segmentHashtags,
    findStanceHashtags,
};
