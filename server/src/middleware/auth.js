import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { unauthorized } from '../utils.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, ver: user.token_version }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

/** Requires a valid "Authorization: Bearer <jwt>" header and sets req.user. */
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized());

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch (error) {
    const message = error.name === 'TokenExpiredError'
      ? 'Your session has expired. Please log in again.'
      : 'Please log in to continue.';
    return next(unauthorized(message));
  }

  const { rows } = await query('SELECT id, token_version FROM users WHERE id = $1', [payload.sub]);
  const user = rows[0];
  // token_version changes when the user logs out of all sessions or changes the password.
  if (!user || user.token_version !== payload.ver) {
    return next(unauthorized('Your session has ended. Please log in again.'));
  }
  req.user = { id: user.id };
  next();
}
