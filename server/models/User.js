import mongoose from 'mongoose';
import { transform } from './toJSON.js';
import { EMAIL_PATTERN } from '../credentials.js';

export const ROLES = ['user', 'admin'];

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      trim: true,
      lowercase: true,
      required: [true, '"email" is required'],
      match: [EMAIL_PATTERN, '"email" must be a valid e-mail address'],
    },
    // Only the bcrypt hash is stored (there is no "password" field anywhere).
    // select: false = excluded from every query unless asked for with .select('+passwordHash').
    passwordHash: {
      type: String,
      required: [true, '"passwordHash" is required'],
      select: false,
    },
    role: {
      type: String,
      enum: { values: ROLES, message: `"role" must be one of: ${ROLES.join(', ')}` },
      default: 'user',
    },
  },
  { timestamps: true, strict: true },
);

userSchema.set('toJSON', { transform });

// A duplicate e-mail is rejected by MongoDB itself (error code 11000), not by a search + insert.
userSchema.index({ email: 1 }, { unique: true });

export default mongoose.model('User', userSchema);
