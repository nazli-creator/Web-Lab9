import mongoose from 'mongoose';
import Book from './models/Book.js';
import Author from './models/Author.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/readinglist';

const authors = [
  { name: 'J.R.R. Tolkien', born: 1892 },
  { name: 'Carl Sagan', born: 1934 },
  { name: 'George Orwell', born: 1903 },
  { name: 'Yuval Noah Harari', born: 1976 },
  { name: 'Ursula K. Le Guin', born: 1929 },
];

// "author" is the author's NAME here; it is replaced by the real id below.
const books = [
  { title: 'The Hobbit', author: 'J.R.R. Tolkien', year: 1937, genre: 'fantasy', read: true, rating: 5, tags: ['classic', 'adventure'] },
  { title: 'The Fellowship of the Ring', author: 'J.R.R. Tolkien', year: 1954, genre: 'fantasy', read: true, rating: 4, tags: ['classic', 'epic'] },
  { title: 'Cosmos', author: 'Carl Sagan', year: 1980, genre: 'science', read: true, rating: 5, tags: ['space', 'classic'] },
  { title: 'Pale Blue Dot', author: 'Carl Sagan', year: 1994, genre: 'science', read: false },
  { title: '1984', author: 'George Orwell', year: 1949, genre: 'fiction', read: true, rating: 4, tags: ['dystopia', 'classic'] },
  { title: 'Animal Farm', author: 'George Orwell', year: 1945, genre: 'fiction', read: false, tags: ['satire'] },
  { title: 'Sapiens', author: 'Yuval Noah Harari', year: 2011, genre: 'history', read: false, tags: ['humanity'] },
  { title: 'Homo Deus', author: 'Yuval Noah Harari', year: 2015, genre: 'non-fiction', read: false },
  { title: 'A Wizard of Earthsea', author: 'Ursula K. Le Guin', year: 1968, genre: 'fantasy', read: true, rating: 3, tags: ['magic'] },
  { title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', year: 1969, genre: 'fiction', read: false },
];

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([Book.init(), Author.init()]); // indexes first
  // Empty both collections, so the script is safe to run again and again.
  await Promise.all([Book.deleteMany({}), Author.deleteMany({})]);

  const createdAuthors = await Author.create(authors);
  const idByName = new Map(createdAuthors.map((a) => [a.name, a._id]));
  await Book.create(books.map((b) => ({ ...b, author: idByName.get(b.author) })));

  console.log(`Seeded ${createdAuthors.length} authors and ${books.length} books.`);
} catch (err) {
  console.error('Seeding failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
