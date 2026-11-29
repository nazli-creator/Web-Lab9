import mongoose from 'mongoose';
import { GENRES } from './models/Book.js';

// Hand-written checks for GET /api/books query options (no validation libraries).

const SORT_FIELDS = ['title', 'year', 'rating', 'createdAt'];
const ORDERS = ['asc', 'desc'];

/** Escapes regular-expression characters so user text is searched literally. */
export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Strict check: an ObjectId or exactly 24 hex characters. (isValidObjectId is looser:
// it also accepts any 12-character string and numbers.)
export function isId(value) {
  return mongoose.isObjectIdOrHexString(value);
}

function single(query, name, errors) {
  const raw = query[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    errors.push(`Query parameter "${name}" must not be repeated or nested`);
    return undefined;
  }
  return raw;
}

function integer(raw, name, min, max, fallback, errors) {
  if (raw === undefined) return fallback;
  if (!/^[0-9]+$/.test(raw)) {
    errors.push(`"${name}" must be an integer`);
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    errors.push(`"${name}" must be between ${min} and ${max}`);
    return fallback;
  }
  return n;
}

/** Returns { value: { filter, sort, order, limit, page } } or { error: [messages] }. */
export function parseListQuery(query) {
  const errors = [];
  const filter = {};

  const genre = single(query, 'genre', errors);
  if (genre !== undefined) {
    if (GENRES.includes(genre)) filter.genre = genre;
    else errors.push(`"genre" must be one of: ${GENRES.join(', ')}`);
  }

  const read = single(query, 'read', errors);
  if (read !== undefined) {
    if (read === 'true' || read === 'false') filter.read = read === 'true';
    else errors.push('"read" must be true or false');
  }

  const author = single(query, 'author', errors);
  if (author !== undefined) {
    if (isId(author)) filter.author = author;
    else errors.push('"author" must be a valid author id');
  }

  const tag = single(query, 'tag', errors);
  if (tag !== undefined) {
    const normalised = tag.trim().toLowerCase();
    if (normalised.length >= 1 && normalised.length <= 20) filter.tags = normalised;
    else errors.push('"tag" must be between 1 and 20 characters');
  }

  const q = single(query, 'q', errors);
  if (q !== undefined && q.trim() !== '') {
    filter.title = { $regex: escapeRegExp(q.trim()), $options: 'i' };
  }

  let sort = 'createdAt';
  const rawSort = single(query, 'sort', errors);
  if (rawSort !== undefined) {
    if (SORT_FIELDS.includes(rawSort)) sort = rawSort;
    else errors.push(`"sort" must be one of: ${SORT_FIELDS.join(', ')}`);
  }

  let order = 'asc';
  const rawOrder = single(query, 'order', errors);
  if (rawOrder !== undefined) {
    if (ORDERS.includes(rawOrder)) order = rawOrder;
    else errors.push('"order" must be asc or desc');
  }

  const limit = integer(single(query, 'limit', errors), 'limit', 1, 50, 10, errors);
  const page = integer(single(query, 'page', errors), 'page', 1, 1_000_000, 1, errors);

  if (errors.length > 0) return { error: errors };
  return { value: { filter, sort, order, limit, page } };
}
