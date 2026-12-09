/**
 * verticals — row-level separation of two client datasets inside ONE database.
 *
 * ── WHY THIS EXISTS ──────────────────────────────────────────────────
 * This deployment serves a live Andhra Pradesh (Jana Sena) client (key `cg`, legacy name). A
 * second, unrelated set
 * of leaders (Maharashtra) has to be collected and reported on from the same
 * running application, without a single row, count or chart of the
 * Chhattisgarh client's data changing.
 *
 * Every document carries a `vertical`. Every read made on behalf of a logged-in
 * user is filtered to the verticals that user is allowed to see. They never
 * mix: a Chhattisgarh user sees `cg` only, the Maharashtra user sees `mh` only.
 *
 * ── THE RULE THAT KEEPS THIS SAFE ────────────────────────────────────
 * `cg` is the DEFAULT. Anything written without an explicit vertical is
 * Chhattisgarh. That is deliberate: the failure mode of a forgotten tag is
 * then "Maharashtra data went missing from the Maharashtra report", which is
 * loud and gets noticed, rather than "Chhattisgarh data leaked into someone
 * else's view", which is silent and does not.
 *
 * ── NO CONTEXT MEANS NO FILTER, AND THAT IS INTENTIONAL ──────────────
 * Background collection, schedulers and CLI scripts run with no logged-in
 * user. They must see everything, or the Maharashtra sources would never be
 * polled. So `currentVerticals()` returns null outside a request and the
 * plugin applies no filter. Anything running outside a request that SHOULD be
 * scoped must say so itself with `runWithVerticals([...])` — the daily report
 * does exactly that.
 */
const { AsyncLocalStorage } = require('node:async_hooks');
const { STATE_NAME, STATE_NAME_NATIVE } = require('./deployment');

/** The deployment's own (Andhra Pradesh, JSP) client. The `mh` vertical stays dormant
 *  unless mh users/sources are seeded (scripts/seed_mh_*.js). */
const DEFAULT_VERTICAL = 'cg';

const VERTICALS = {
    // Key `cg` is legacy (DB value inherited from the cloned codebase); in this
    // deployment it is the Andhra Pradesh (Jana Sena Party) host client.
    cg: {
        key: 'cg',
        label: STATE_NAME,
        state_name: STATE_NAME,
        state_name_native: STATE_NAME_NATIVE,
        /** The resident client — this is the deployment's reason for existing. */
        is_host: true,
    },
    mh: {
        key: 'mh',
        label: 'Maharashtra',
        state_name: 'Maharashtra',
        state_name_native: 'महाराष्ट्र',
        is_host: false,
    },
    /**
     * Incidents monitored for someone other than either client (an event such
     * as "Mahesh Babu Foundation — negative coverage"). The EVENT itself lives
     * in the client's vertical, so it is created and run from the normal
     * Events page; the posts, comments and analyses it collects are stamped
     * `ext` (Event.data_vertical), which no account is given — so none of it
     * can reach a client's feeds, counts or dashboards. The event's own
     * dashboard and report read `ext` explicitly.
     */
    ext: {
        key: 'ext',
        label: 'External incidents',
        state_name: '',
        state_name_native: '',
        is_host: false,
    },
};

const VERTICAL_KEYS = Object.keys(VERTICALS);
const isVertical = (v) => Object.prototype.hasOwnProperty.call(VERTICALS, String(v || ''));

/**
 * Per-request store. A mutable object is placed on the stack at the very top of
 * the request so that `protect()` can fill in the user's verticals later,
 * once the JWT has actually been resolved, without re-entering `run()`.
 */
const storage = new AsyncLocalStorage();

/**
 * Run `fn` inside a vertical context.
 *
 * ⚠ THE `await` IS LOAD-BEARING. A Mongoose query is lazy: `Model.find()`
 * builds a Query and runs nothing until it is awaited, and the `pre` hook that
 * applies the vertical filter fires at EXECUTION time, not construction time.
 *
 * So `storage.run(store, () => Model.find())` returns an unexecuted Query, the
 * store pops as `run()` returns, and the caller's `await` then executes it with
 * NO CONTEXT AND THEREFORE NO FILTER. That is not a hypothetical: it made the
 * isolation test report identical counts for both clients — every row visible
 * to everyone — while every unit-level check still passed.
 *
 * Awaiting inside the store makes the helper correct whether the callback
 * returns a value, a promise, or a lazy Query.
 */
const runWithVerticals = (verticals, fn) => storage.run(
    { verticals: normalize(verticals) },
    async () => fn(),
);

/** Open a store whose verticals are filled in later by the auth middleware. */
const runWithPendingVerticals = (fn) => storage.run({ verticals: null }, fn);

const setVerticals = (verticals) => {
    const store = storage.getStore();
    if (store) store.verticals = normalize(verticals);
};

/** null ⇒ unscoped (no request context). An array ⇒ scope to exactly these. */
const currentVerticals = () => {
    const store = storage.getStore();
    const v = store ? store.verticals : null;
    return Array.isArray(v) && v.length > 0 ? v : null;
};

function normalize(verticals) {
    if (!verticals) return null;
    const list = (Array.isArray(verticals) ? verticals : [verticals])
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(isVertical);
    return list.length > 0 ? [...new Set(list)] : null;
}

/**
 * Which verticals a user may see.
 *
 * A user with nothing recorded gets `cg` — every account that exists today
 * predates this feature and belongs to the Chhattisgarh client. Defaulting to
 * "all" instead would hand the entire Maharashtra dataset to every existing
 * login the moment this ships.
 */
const verticalsForUser = (user) => normalize(user && user.verticals) || [DEFAULT_VERTICAL];

module.exports = {
    DEFAULT_VERTICAL,
    VERTICALS,
    VERTICAL_KEYS,
    isVertical,
    runWithVerticals,
    runWithPendingVerticals,
    setVerticals,
    currentVerticals,
    verticalsForUser,
};
