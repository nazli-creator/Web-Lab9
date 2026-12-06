import mongoose from 'mongoose';
import { transform } from './toJSON.js';

export const GENRES = ['fiction', 'non-fiction', 'science', 'history', 'fantasy', 'other'];

const currentYear = () => new Date().getFullYear();

// Rating rule, in one place: a rating is an integer 1-5 and only a read book can have one.
const RATING_NEEDS_READ = 'A rating is allowed only when the book is read';

const tagSchemaType = {
  type: String,
  trim: true,
  lowercase: true,
  minLength: [1, 'each tag must be between 1 and 20 characters'],
  maxLength: [20, 'each tag must be between 1 and 20 characters'],
};

const bookSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      trim: true,
      required: [true, '"title" is required'],
      minLength: [1, '"title" must be between 1 and 100 characters'],
      maxLength: [100, '"title" must be between 1 and 100 characters'],
    },
    // The user who owns the book. Always set by the server from the token, never from the body.
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, '"owner" is required'],
      immutable: true, // an owner can never be changed after creation
    },
    // Referenced (not embedded): authors are their own resource, shared by many books.
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Author',
      required: [true, '"author" is required'],
    },
    year: {
      type: Number,
      required: [true, '"year" is required'],
      validate: {
        validator: (value) => Number.isInteger(value) && value >= 1000 && value <= currentYear(),
        message: () => `"year" must be an integer between 1000 and ${currentYear()}`,
      },
    },
    genre: {
      type: String,
      enum: { values: GENRES, message: `"genre" must be one of: ${GENRES.join(', ')}` },
      default: 'other',
    },
    read: {
      type: Boolean,
      default: false,
      // Needed so that sending only { read: false } for a rated book is rejected too
      // (Mongoose validates only the modified paths when saving).
      validate: {
        validator(value) {
          return value === true || this.rating === null || this.rating === undefined;
        },
        message: RATING_NEEDS_READ,
      },
    },
    rating: {
      type: Number,
      default: null,
      validate: [
        {
          validator: (value) =>
            value === null || value === undefined || (Number.isInteger(value) && value >= 1 && value <= 5),
          message: '"rating" must be an integer from 1 to 5, or null',
        },
        {
          validator(value) {
            return value === null || value === undefined || this.read === true;
          },
          message: RATING_NEEDS_READ,
        },
      ],
    },
    // Embedded (not referenced): tags are small, belong to one book and are always read with it.
    tags: {
      type: [tagSchemaType],
      default: [],
      validate: {
        validator: (value) => value.length <= 5,
        message: 'a book can have at most 5 tags',
      },
    },
  },
  { timestamps: true, strict: true },
);

bookSchema.set('toJSON', { transform });

// Same title (case-insensitive) + same author = duplicate, but PER OWNER: two users may both
// have "Dune" by the same author, one user may not have it twice. Enforced by MongoDB itself.
bookSchema.index({ owner: 1, title: 1, author: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export default mongoose.model('Book', bookSchema);
