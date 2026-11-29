// The ONE place where database errors become HTTP answers. Every route uses it.

const DUPLICATE_MESSAGES = {
  title: 'A book with the same title and author already exists',
  name: 'An author with this name already exists',
};

/**
 * Returns { status, body } for a ValidationError (400), a CastError (400) or a
 * duplicate key error (409, code 11000). Returns null for anything else, which
 * must be passed on as a real server error.
 */
export function translateError(err) {
  if (err?.name === 'ValidationError') {
    const details = [...new Set(Object.values(err.errors).map((e) => e.message))];
    return { status: 400, body: { error: 'Validation failed', details } };
  }
  if (err?.name === 'CastError') {
    return { status: 400, body: { error: `Invalid value for "${err.path}"` } };
  }
  if (err?.code === 11000) {
    const key = Object.keys(err.keyPattern ?? {})[0];
    return { status: 409, body: { error: DUPLICATE_MESSAGES[key] ?? 'Duplicate value' } };
  }
  return null;
}

/**
 * Wraps an async route handler: database errors are translated, anything else
 * goes to the error middleware. The handler sends exactly one response.
 */
export function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (err) {
      const translated = translateError(err);
      if (translated && !res.headersSent) {
        return res.status(translated.status).json(translated.body);
      }
      return next(err);
    }
  };
}
