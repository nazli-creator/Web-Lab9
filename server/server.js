import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import Book from './models/Book.js';
import Author from './models/Author.js';
import User from './models/User.js';
import { route } from './errors.js';
import { parseListQuery, isId } from './query.js';
import { BCRYPT_COST, MAX_PASSWORD_BYTES, normalizeEmail, validateCredentials } from './credentials.js';
import { requestLogger } from './middleware/logger.js';
import { validateId } from './middleware/validateId.js';
import { requireAuth, requireRole, signToken } from './middleware/auth.js';

const PORT = process.env.PORT || 3000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/readinglist';

// The signing secret must come from the environment and be long enough: fail BEFORE listening.
const MIN_SECRET_LENGTH = 32;
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < MIN_SECRET_LENGTH) {
  console.error(
    `JWT_SECRET is missing or shorter than ${MIN_SECRET_LENGTH} characters. ` +
      'Set it in server/.env (see .env.example for a command that generates a strong one).',
  );
  process.exit(1);
}

// Self-study: print every query Mongoose sends to MongoDB (set MONGOOSE_DEBUG=true).
if (process.env.MONGOOSE_DEBUG === 'true') mongoose.set('debug', true);

const BOOK_FIELDS = ['title', 'author', 'year', 'genre', 'read', 'rating', 'tags']; // never "owner"
const AUTHOR_FIELDS = ['name', 'born'];

// A real bcrypt hash of a throw-away password. When the e-mail is unknown, the password is
// compared against THIS hash, so "unknown e-mail" costs the same time as "wrong password".
const DUMMY_HASH = await bcrypt.hash('not-a-real-password', BCRYPT_COST);

const app = express();

// ---------- Middleware, in a deliberate order ----------

// 1. Logger first: it sees EVERY request, including preflights and rejected ones.
app.use(requestLogger);
// 2. CORS before requireAuth: the browser's preflight (OPTIONS) never carries a token,
//    so it must be answered here, before any authentication. One exact origin (never "*").
//    X-Total-Count and Location must be exposed, otherwise the browser hides them.
app.use(cors({ origin: CLIENT_ORIGIN, exposedHeaders: ['X-Total-Count', 'Location'] }));
// 3. Body parsing before the routes (and before register/login, which read the body).
app.use(express.json());

// ---------- helpers ----------

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Copies only the known fields that are present in the body. */
function pick(body, fields) {
  const picked = {};
  for (const field of fields) {
    if (Object.hasOwn(body, field)) picked[field] = body[field];
  }
  return picked;
}

function rejectBadBody(req, res) {
  if (isObject(req.body)) return false;
  res.status(400).json({ error: 'Request body must be a JSON object' });
  return true;
}

/**
 * The "author" of a book must be the id of an EXISTING author.
 * Sends the 400 and returns true when it is not.
 */
async function rejectBadAuthor(res, authorId) {
  if (typeof authorId !== 'string' || !isId(authorId)) {
    res.status(400).json({ error: '"author" must be the id of an existing author' });
    return true;
  }
  if (!(await Author.exists({ _id: authorId }))) {
    res.status(400).json({ error: `Author ${authorId} does not exist` });
    return true;
  }
  return false;
}

// Populate only what the client needs: the author's id and name.
const withAuthor = (query) => query.populate('author', 'name');

// ---------- Public routes (registered BEFORE the requireAuth lines further down) ----------

app.post('/api/auth/register', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  // Only e-mail and password are read: a "role" (or anything else) in the body is ignored.
  const { email, password } = req.body;
  const problems = validateCredentials(email, password);
  if (problems.length > 0) {
    return res.status(400).json({ error: 'Validation failed', details: problems });
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  // The duplicate check is the database's unique index (code 11000 -> 409 in route()).
  const user = await User.create({ email: normalizeEmail(email), passwordHash, role: 'user' });
  return res.status(201).json(user); // toJSON removes passwordHash
}));

app.post('/api/auth/login', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: '"email" and "password" are required strings' });
  }

  const user = await User.findOne({ email: normalizeEmail(email) }).select('+passwordHash');
  // ALWAYS run one bcrypt comparison, with the dummy hash when the user does not exist.
  const matches = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  // bcrypt ignores everything after 72 bytes, so a longer password must never be accepted.
  const tooLong = Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES;

  if (!user || !matches || tooLong) {
    // The same status, message and header for "unknown e-mail" and "wrong password".
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  return res.status(200).json({ token: signToken(user), user });
}));

// ---------- Protected prefixes: everything registered AFTER these lines needs a token ----------
// requireAuth is attached to path PREFIXES, so a route added later under /api/books
// (or /api/authors ...) is protected automatically.

app.use('/api/me', requireAuth);
app.use('/api/books', requireAuth);
app.use('/api/stats', requireAuth);
app.use('/api/authors', requireAuth);

app.get('/api/me', (req, res) => {
  res.status(200).json(req.user);
});

// ---------- Authors (shared by all users) ----------

app.get('/api/authors', route(async (req, res) => {
  const authors = await Author.find().collation({ locale: 'en', strength: 2 }).sort({ name: 1 });
  res.status(200).json(authors);
}));

app.get('/api/authors/:id', validateId, route(async (req, res) => {
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  return res.status(200).json(author);
}));

app.post('/api/authors', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const author = await Author.create(pick(req.body, AUTHOR_FIELDS));
  res.status(201).location(`/api/authors/${author.id}`).json(author);
}));

// Changing or deleting an author is for administrators only: requireRole runs right after
// requireAuth (the prefix line above) and BEFORE the id check, so a normal user always gets 403.
app.patch('/api/authors/:id', requireRole('admin'), validateId, route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  author.set(pick(req.body, AUTHOR_FIELDS));
  await author.save();
  return res.status(200).json(author);
}));

app.delete('/api/authors/:id', requireRole('admin'), validateId, route(async (req, res) => {
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  // MongoDB has no foreign keys: referential integrity is our job. Books of ANY user count.
  if (await Book.exists({ author: author._id })) {
    return res.status(409).json({ error: 'Cannot delete an author who still has books' });
  }
  await author.deleteOne();
  return res.status(204).end();
}));

// ---------- Statistics (only the caller's own books) ----------

app.get('/api/stats', route(async (req, res) => {
  // Computed by MongoDB with the aggregation pipeline, on every request.
  // $match comes first so that ONLY the caller's books are counted.
  const [result] = await Book.aggregate([
    { $match: { owner: req.user._id } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              read: { $sum: { $cond: ['$read', 1, 0] } },
              averageRating: { $avg: '$rating' }, // $avg ignores null: only rated books count
            },
          },
        ],
        byGenre: [{ $group: { _id: '$genre', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      },
    },
  ]);
  const totals = result.totals[0] ?? { total: 0, read: 0, averageRating: null };
  res.status(200).json({
    total: totals.total,
    read: totals.read,
    unread: totals.total - totals.read,
    averageRating: totals.averageRating === null ? null : Math.round(totals.averageRating * 10) / 10,
    byGenre: Object.fromEntries(result.byGenre.map((g) => [g._id, g.count])),
  });
}));

// ---------- Books (owner only: EVERY query below includes the owner) ----------

app.get('/api/books', route(async (req, res) => {
  const { value, error } = parseListQuery(req.query);
  if (error) return res.status(400).json({ error: error.join('; ') });
  const { sort, order, limit, page } = value;
  const filter = { ...value.filter, owner: req.user._id };
  const direction = order === 'desc' ? -1 : 1;

  // The page and the total count run at the same time. The count uses the SAME
  // filter (owner included) but no skip/limit. "_id" breaks ties so paging is stable.
  const [books, total] = await Promise.all([
    withAuthor(
      Book.find(filter)
        .collation({ locale: 'en', strength: 2 })
        .sort({ [sort]: direction, _id: direction })
        .skip((page - 1) * limit)
        .limit(limit),
    ),
    Book.countDocuments(filter),
  ]);
  res.set('X-Total-Count', String(total));
  return res.status(200).json(books);
}));

// A book that does not exist and a book of another user give the SAME 404.
app.get('/api/books/:id', validateId, route(async (req, res) => {
  const book = await withAuthor(Book.findOne({ _id: req.params.id, owner: req.user._id }));
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  return res.status(200).json(book);
}));

app.post('/api/books', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const fields = pick(req.body, BOOK_FIELDS);
  if (Object.hasOwn(fields, 'author') && (await rejectBadAuthor(res, fields.author))) return;
  // The owner comes from the verified token (req.user), never from the request body.
  // A missing author falls through to the schema's "required" rule (400 with details).
  const book = await Book.create({ ...fields, owner: req.user._id });
  await book.populate('author', 'name');
  res.status(201).location(`/api/books/${book.id}`).json(book);
}));

app.put('/api/books/:id', validateId, route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const book = await Book.findOne({ _id: req.params.id, owner: req.user._id });
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  if (Object.hasOwn(req.body, 'author') && (await rejectBadAuthor(res, req.body.author))) return;

  // PUT replaces the book: omitted optional fields return to their defaults
  // (read the defaults from a blank document, so they live only in the schema).
  // "owner" is not in BOOK_FIELDS, so it cannot be changed.
  const blank = new Book();
  for (const field of BOOK_FIELDS) {
    book.set(field, Object.hasOwn(req.body, field) ? req.body[field] : blank.get(field));
  }
  await book.save(); // the whole book is validated by the schema
  await book.populate('author', 'name');
  return res.status(200).json(book);
}));

app.patch('/api/books/:id', validateId, route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  // find (with the owner) -> change -> save(): the schema validates the book as a whole.
  const book = await Book.findOne({ _id: req.params.id, owner: req.user._id });
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  const changes = pick(req.body, BOOK_FIELDS);
  if (Object.hasOwn(changes, 'author') && (await rejectBadAuthor(res, changes.author))) return;
  book.set(changes);
  await book.save();
  await book.populate('author', 'name');
  return res.status(200).json(book);
}));

app.delete('/api/books/:id', validateId, route(async (req, res) => {
  const book = await Book.findOne({ _id: req.params.id, owner: req.user._id });
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  await book.deleteOne();
  return res.status(204).end();
}));

// ---------- 404 fallback (Express 5: no '*' wildcard) ----------

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---------- Error-handling middleware (4 parameters, after all routes) ----------

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ error: 'Malformed JSON in request body' });
  }
  if (err.status === 413 || err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  console.error(err); // the error itself, never the request (no body, no Authorization header)
  return res.status(500).json({ error: 'Something went wrong' });
});

// ---------- Start: connect to MongoDB first, then listen ----------

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  // Make the indexes match the schemas BEFORE the first request: this creates the new
  // per-owner book index and drops the old global (title, author) one from assignment 10.
  await Promise.all([Book.syncIndexes(), Author.syncIndexes(), User.syncIndexes()]);
} catch (err) {
  console.error(`Cannot connect to MongoDB (${err.message}). Is the database running? Try: docker compose up -d`);
  process.exit(1);
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT} (allowed origin: ${CLIENT_ORIGIN})`);
});
