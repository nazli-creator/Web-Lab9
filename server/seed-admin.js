import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import User from './models/User.js';
import { BCRYPT_COST, normalizeEmail, validateCredentials } from './credentials.js';

// Administrators are created ONLY here, never through the API.
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/readinglist';
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    'ADMIN_EMAIL and ADMIN_PASSWORD must be set. Example:\n' +
      '  ADMIN_EMAIL=boss@example.com ADMIN_PASSWORD=a-long-password npm run seed-admin\n' +
      '(or put both in server/.env).',
  );
  process.exit(1);
}
const problems = validateCredentials(ADMIN_EMAIL, ADMIN_PASSWORD);
if (problems.length > 0) {
  console.error(`Invalid admin credentials: ${problems.join('; ')}`);
  process.exit(1);
}

try {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await User.syncIndexes();
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, BCRYPT_COST);
  // Create the administrator, or replace the password and role of the existing account with that e-mail.
  const admin = await User.findOneAndUpdate(
    { email: normalizeEmail(ADMIN_EMAIL) },
    { $set: { passwordHash, role: 'admin' } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  );
  console.log(`Administrator ready: ${admin.email}`);
} catch (err) {
  console.error('Creating the administrator failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
