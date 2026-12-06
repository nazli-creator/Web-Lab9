import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { isId } from '../query.js';

const ALGORITHM = 'HS256';

/** The generic 401: the same body whatever was wrong, so it tells an attacker nothing. */
function unauthorized(res) {
  res.set('WWW-Authenticate', 'Bearer');
  return res.status(401).json({ error: 'Authentication required' });
}

// "3600" in an environment variable is a STRING; jsonwebtoken reads a numeric string as
// milliseconds, so a plain number of seconds is converted to a Number first.
function tokenLifetime() {
  const raw = process.env.JWT_EXPIRES_IN || '1h';
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

/** Creates a signed token. The payload holds ONLY the user's id (sub) and role. */
export function signToken(user) {
  return jwt.sign({ role: user.role }, process.env.JWT_SECRET, {
    algorithm: ALGORITHM,
    subject: user.id,
    expiresIn: tokenLifetime(),
  });
}

/**
 * Reads "Authorization: Bearer <token>", VERIFIES it (signature, expiry, algorithm),
 * loads the user from the database and sets req.user.
 * - anything that is the client's fault is a 401
 * - anything else (e.g. the database is down) is passed on with next(err) and becomes a 500
 */
export async function requireAuth(req, res, next) {
  try {
    const header = req.get('Authorization');
    const match = typeof header === 'string' ? /^Bearer +(\S+)$/i.exec(header) : null;
    if (!match) return unauthorized(res);

    let payload;
    try {
      // algorithms is pinned: a token that claims "alg: none" (or any other) is rejected.
      payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: [ALGORITHM] });
    } catch (err) {
      // TokenExpiredError and NotBeforeError are subclasses of JsonWebTokenError.
      if (err instanceof jwt.JsonWebTokenError) return unauthorized(res);
      throw err;
    }

    if (typeof payload.sub !== 'string' || !isId(payload.sub)) return unauthorized(res);

    // The role is read from the DATABASE, not from the token: a demoted or deleted user
    // loses access immediately, and the token's role is never used for a decision.
    const user = await User.findById(payload.sub);
    if (!user) return unauthorized(res);

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/** requireRole('admin') returns a middleware: 403 unless req.user.role is allowed. Run it after requireAuth. */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new Error('requireRole must run after requireAuth'));
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do this' });
    }
    return next();
  };
}
