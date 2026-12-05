const ApiError = require("../core/ApiError");
const { verifyAccessToken } = require("../modules/auth/token.service");

// Stamps User.lastActiveAt at most once per 5 minutes per user (per process),
// fire-and-forget, so a busy user costs one small write, not one per request.
const ACTIVE_EVERY = 5 * 60 * 1000;
const lastStamp = new Map();
function markActive(userId) {
  const now = Date.now();
  if (!userId || now - (lastStamp.get(userId) || 0) < ACTIVE_EVERY) return;
  lastStamp.set(userId, now);
  if (lastStamp.size > 50000) lastStamp.clear(); // shortcut: bounded memory; a clear only means a few extra writes
  require("../modules/auth/user.model")
    .updateOne({ _id: userId }, { $set: { lastActiveAt: new Date(now) } })
    .catch(() => {});
}

function readToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return null;
}

// Populates req.user when a valid token is present, but never rejects.
// Storefront browsing uses this: an anonymous visitor still gets prices and
// stock, a signed-in one additionally gets their cart and wishlist state.
function optionalAuth(req, _res, next) {
  const token = readToken(req);
  if (!token) return next();
  try {
    const claims = verifyAccessToken(token);
    req.user = {
      id: claims.sub,
      role: claims.role,
      permissions: claims.perms || [],
      name: claims.name,
    };
    markActive(claims.sub);
  } catch {
    // An expired or malformed token is treated as "not signed in" here; the
    // routes that actually need identity use requireAuth and will say so.
  }
  return next();
}

function requireAuth(req, _res, next) {
  const token = readToken(req);
  if (!token) return next(ApiError.unauthorized("Sign in to continue"));
  try {
    const claims = verifyAccessToken(token);
    req.user = {
      id: claims.sub,
      role: claims.role,
      permissions: claims.perms || [],
      name: claims.name,
    };
    markActive(claims.sub);
    return next();
  } catch (err) {
    return next(err);
  }
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized("Sign in to continue"));
  if (!roles.includes(req.user.role)) {
    return next(ApiError.forbidden(`This endpoint is for: ${roles.join(", ")}`));
  }
  return next();
};

// Routes declare what they need ("catalog.manage"); who has it is a data
// question answered by the user's role and per-user grants.
const requirePermission = (...needed) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized("Sign in to continue"));
  const held = new Set(req.user.permissions || []);
  const missing = needed.filter((p) => !held.has(p));
  if (missing.length) {
    return next(ApiError.forbidden(`Missing permission: ${missing.join(", ")}`));
  }
  return next();
};

// Coarse gate for an endpoint that several kinds of staff reach by different
// routes — a store manager advances an order with orders.manage, a delivery
// partner with delivery.fulfil. *Which* move each may actually make is then
// decided by the order state machine, not here.
const requireAnyPermission = (...accepted) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized("Sign in to continue"));
  const held = new Set(req.user.permissions || []);
  if (accepted.some((p) => held.has(p))) return next();
  return next(ApiError.forbidden(`Requires one of: ${accepted.join(", ")}`));
};

module.exports = {
  optionalAuth,
  requireAuth,
  requireRole,
  requirePermission,
  requireAnyPermission,
};
