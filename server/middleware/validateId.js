import { isId } from '../query.js';

// Replaces the inline id checks: a malformed :id is a 400, before any database work.
export function validateId(req, res, next) {
  if (!isId(req.params.id)) {
    return res.status(400).json({ error: 'The id in the URL is not a valid id' });
  }
  return next();
}
