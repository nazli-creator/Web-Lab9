import mongoose from 'mongoose';
import { transform } from './toJSON.js';

const authorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      required: [true, '"name" is required'],
      minLength: [1, '"name" must be between 1 and 100 characters'],
      maxLength: [100, '"name" must be between 1 and 100 characters'],
    },
    born: {
      type: Number,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          (Number.isInteger(value) && value >= 1000 && value <= new Date().getFullYear()),
        message: () => `"born" must be an integer between 1000 and ${new Date().getFullYear()}`,
      },
    },
  },
  { timestamps: true, strict: true },
);

authorSchema.set('toJSON', { transform });

// Unique author names. Collation strength 2 = case-insensitive ("tolkien" = "Tolkien").
authorSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export default mongoose.model('Author', authorSchema);
