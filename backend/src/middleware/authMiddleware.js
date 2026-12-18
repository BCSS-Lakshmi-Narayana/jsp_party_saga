const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { hasAnyRole, normalizeRole } = require('../utils/authIdentity');
const { buildScope } = require('./scopeMiddleware');
const { getJwtSecret } = require('../config/jwtSecret');
const { verticalsForUser, setVerticals } = require('../config/verticals');

// Short-lived cache of the logged-in user row. Every authenticated request used
// to cost one round trip to the database just to load this, and the dashboard
// fires 15-20 requests at once. Entries are stored as plain objects and turned
// back into a fresh document per request, so no request shares or mutates
// another's copy. A role change or deactivation takes effect within the TTL,
// or immediately where invalidateAuthUser() is called.
const AUTH_USER_TTL_MS = Number(process.env.AUTH_USER_CACHE_MS || 15000);
const authUserCache = new Map();

const invalidateAuthUser = (userId) => {
  if (userId === undefined) authUserCache.clear();
  else authUserCache.delete(String(userId));
};

const loadAuthUser = async (userId) => {
  const key = String(userId);
  const hit = authUserCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return User.hydrate(hit.doc);
  const doc = await User.findOne({ id: userId }).select('-password').lean();
  if (!doc) { authUserCache.delete(key); return null; }
  if (authUserCache.size > 500) authUserCache.delete(authUserCache.keys().next().value);
  authUserCache.set(key, { doc, expiresAt: Date.now() + AUTH_USER_TTL_MS });
  return User.hydrate(doc);
};

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, getJwtSecret());

      // Get user from the token
      req.user = await loadAuthUser(decoded.user_id);

      if (!req.user) {
        return res.status(401).json({ message: 'Not authorized, user not found' });
      }
      // Legacy role values (e.g. 'nara_lokesh' from the AP deployment) are
      // mapped to their current names, so every role check downstream sees one
      // vocabulary and a later save() passes the enum.
      req.user.role = normalizeRole(req.user.role);

      // Which client's data this login may see. Set before any controller
      // runs, so every query made for this request is already filtered —
      // including the raw-driver reads, which take it from the same store.
      req.verticals = verticalsForUser(req.user);
      setVerticals(req.verticals);

      req.scope = buildScope(req.user);

      next();
    } catch (error) {
      console.error(error);
      res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    res.status(401).json({ message: 'Not authorized, no token' });
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!hasAnyRole(req.user.role, roles)) {
      return res.status(403).json({ 
        message: `User role ${req.user.role} is not authorized to access this route`
      });
    }
    next();
  };
};

module.exports = { protect, authorize, invalidateAuthUser };
