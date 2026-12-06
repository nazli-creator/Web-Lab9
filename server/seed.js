import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import Book from './models/Book.js';
import Author from './models/Author.js';
import User from './models/User.js';
import { BCRYPT_COST, validateCredentials } from './credentials.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/readinglist';

// All seeded accounts share one password, read from the environment (never from this file).
const SEED_PASSWORD = process.env.SEED_PASSWORD;
const passwordProblems = validateCredentials('seed@example.com', SEED_PASSWORD);
if (passwordProblems.length > 0) {
  console.error(`SEED_PASSWORD is missing or invalid (${passwordProblems.join('; ')}). Set it in server/.env.`);
  process.exit(1);
}

const users = [
  { email: 'alice@example.com', role: 'user' },
  { email: 'bob@example.com', role: 'user' },
  { email: 'admin@example.com', role: 'admin' },
];

const authors = [
  { name: 'J.R.R. Tolkien', born: 1892 },
  { name: 'Carl Sagan', born: 1934 },
  { name: 'George Orwell', born: 1903 },
  { name: 'Yuval Noah Harari', born: 1976 },
  { name: 'Ursula K. Le Guin', born: 1929 },
];

// "owner" is a user's e-mail and "author" is the author's NAME here; both are replaced by real ids below.
const books = [
  // Alice
  { owner: 'alice@example.com', title: 'The Hobbit', author: 'J.R.R. Tolkien', year: 1937, genre: 'fantasy', read: true, rating: 5, tags: ['classic', 'adventure'] },
  { owner: 'alice@example.com', title: 'Cosmos', author: 'Carl Sagan', year: 1980, genre: 'science', read: true, rating: 5, tags: ['space', 'classic'] },
  { owner: 'alice@example.com', title: 'Pale Blue Dot', author: 'Carl Sagan', year: 1994, genre: 'science', read: false },
  { owner: 'alice@example.com', title: '1984', author: 'George Orwell', year: 1949, genre: 'fiction', read: true, rating: 4, tags: ['dystopia', 'classic'] },
  { owner: 'alice@example.com', title: 'Sapiens', author: 'Yuval Noah Harari', year: 2011, genre: 'history', read: false, tags: ['humanity'] },
  // Bob (note: the same title + author as one of Alice's books is allowed, because uniqueness is per owner)
  { owner: 'bob@example.com', title: 'The Hobbit', author: 'J.R.R. Tolkien', year: 1937, genre: 'fantasy', read: false },
  { owner: 'bob@example.com', title: 'Animal Farm', author: 'George Orwell', year: 1945, genre: 'fiction', read: true, rating: 3, tags: ['satire'] },
  { owner: 'bob@example.com', title: 'A Wizard of Earthsea', author: 'Ursula K. Le Guin', year: 1968, genre: 'fantasy', read: true, rating: 4, tags: ['magic'] },
  { owner: 'bob@example.com', title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', year: 1969, genre: 'fiction', read: false },
  { owner: 'bob@example.com', title: 'Homo Deus', author: 'Yuval Noah Harari', year: 2015, genre: 'non-fiction', read: false },
];

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  // Indexes first (this also drops the old global book index from the previous assignment).
  await Promise.all([Book.syncIndexes(), Author.syncIndexes(), User.syncIndexes()]);
  // Empty all three collections, so the script is safe to run again and again.
  await Promise.all([Book.deleteMany({}), Author.deleteMany({}), User.deleteMany({})]);

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, BCRYPT_COST);
  const createdUsers = await User.create(users.map((user) => ({ ...user, passwordHash })));
  const createdAuthors = await Author.create(authors);

  const userIdByEmail = new Map(createdUsers.map((u) => [u.email, u._id]));
  const authorIdByName = new Map(createdAuthors.map((a) => [a.name, a._id]));
  await Book.create(
    books.map((b) => ({ ...b, owner: userIdByEmail.get(b.owner), author: authorIdByName.get(b.author) })),
  );

  console.log(
    `Seeded ${createdUsers.length} users (2 users + 1 admin), ${createdAuthors.length} authors and ${books.length} books.`,
  );
} catch (err) {
  console.error('Seeding failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
