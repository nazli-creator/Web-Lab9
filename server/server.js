import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import Book from './models/Book.js';
import Author from './models/Author.js';
import { route } from './errors.js';
import { parseListQuery, isId } from './query.js';

const PORT = process.env.PORT || 3000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/readinglist';

// Self-study: print every query Mongoose sends to MongoDB (set MONGOOSE_DEBUG=true).
if (process.env.MONGOOSE_DEBUG === 'true') mongoose.set('debug', true);

const BOOK_FIELDS = ['title', 'author', 'year', 'genre', 'read', 'rating', 'tags'];
const AUTHOR_FIELDS = ['name', 'born'];

const app = express();

// CORS: one exact origin (never "*"). X-Total-Count and Location must be exposed,
// otherwise the browser hides them from the React client.
app.use(cors({ origin: CLIENT_ORIGIN, exposedHeaders: ['X-Total-Count', 'Location'] }));
// Body parsing must be registered BEFORE the routes.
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

/** Sends the 400 for an id that is not a valid ObjectId. Returns true when it did. */
function rejectBadId(res, id, label) {
  if (isId(id)) return false;
  res.status(400).json({ error: `${label} id is not a valid id` });
  return true;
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

// ---------- Authors ----------

app.get('/api/authors', route(async (req, res) => {
  const authors = await Author.find().collation({ locale: 'en', strength: 2 }).sort({ name: 1 });
  res.status(200).json(authors);
}));

app.get('/api/authors/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Author')) return;
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  return res.status(200).json(author);
}));

app.post('/api/authors', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const author = await Author.create(pick(req.body, AUTHOR_FIELDS));
  res.status(201).location(`/api/authors/${author.id}`).json(author);
}));

app.patch('/api/authors/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Author')) return;
  if (rejectBadBody(req, res)) return;
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  author.set(pick(req.body, AUTHOR_FIELDS));
  await author.save();
  return res.status(200).json(author);
}));

app.delete('/api/authors/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Author')) return;
  const author = await Author.findById(req.params.id);
  if (!author) return res.status(404).json({ error: `Author ${req.params.id} not found` });
  // MongoDB has no foreign keys: referential integrity is our job.
  if (await Book.exists({ author: author._id })) {
    return res.status(409).json({ error: 'Cannot delete an author who still has books' });
  }
  await author.deleteOne();
  return res.status(204).end();
}));

// ---------- Statistics ----------

app.get('/api/stats', route(async (req, res) => {
  // Computed by MongoDB with the aggregation pipeline, on every request.
  const [result] = await Book.aggregate([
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

// ---------- Books ----------

app.get('/api/books', route(async (req, res) => {
  const { value, error } = parseListQuery(req.query);
  if (error) return res.status(400).json({ error: error.join('; ') });
  const { filter, sort, order, limit, page } = value;
  const direction = order === 'desc' ? -1 : 1;

  // The page and the total count run at the same time. The count uses the SAME
  // filter but no skip/limit. "_id" breaks ties so paging is stable.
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

app.get('/api/books/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Book')) return;
  const book = await withAuthor(Book.findById(req.params.id));
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  return res.status(200).json(book);
}));

app.post('/api/books', route(async (req, res) => {
  if (rejectBadBody(req, res)) return;
  const fields = pick(req.body, BOOK_FIELDS);
  if (Object.hasOwn(fields, 'author') && (await rejectBadAuthor(res, fields.author))) return;
  // A missing author falls through to the schema's "required" rule (400 with details).
  const book = await Book.create(fields);
  await book.populate('author', 'name');
  res.status(201).location(`/api/books/${book.id}`).json(book);
}));

app.put('/api/books/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Book')) return;
  if (rejectBadBody(req, res)) return;
  const book = await Book.findById(req.params.id);
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  if (Object.hasOwn(req.body, 'author') && (await rejectBadAuthor(res, req.body.author))) return;

  // PUT replaces the book: omitted optional fields return to their defaults
  // (read the defaults from a blank document, so they live only in the schema).
  const blank = new Book();
  for (const field of BOOK_FIELDS) {
    book.set(field, Object.hasOwn(req.body, field) ? req.body[field] : blank.get(field));
  }
  await book.save(); // the whole book is validated by the schema
  await book.populate('author', 'name');
  return res.status(200).json(book);
}));

app.patch('/api/books/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Book')) return;
  if (rejectBadBody(req, res)) return;
  // find -> change -> save(): the schema validates the book as a whole.
  const book = await Book.findById(req.params.id);
  if (!book) return res.status(404).json({ error: `Book ${req.params.id} not found` });
  const changes = pick(req.body, BOOK_FIELDS);
  if (Object.hasOwn(changes, 'author') && (await rejectBadAuthor(res, changes.author))) return;
  book.set(changes);
  await book.save();
  await book.populate('author', 'name');
  return res.status(200).json(book);
}));

app.delete('/api/books/:id', route(async (req, res) => {
  if (rejectBadId(res, req.params.id, 'Book')) return;
  const book = await Book.findById(req.params.id);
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
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
});

// ---------- Start: connect to MongoDB first, then listen ----------

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  // Make sure the unique indexes exist before the first request is accepted.
  await Promise.all([Book.init(), Author.init()]);
} catch (err) {
  console.error(`Cannot connect to MongoDB (${err.message}). Is the database running? Try: docker compose up -d`);
  process.exit(1);
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT} (allowed origin: ${CLIENT_ORIGIN})`);
});
