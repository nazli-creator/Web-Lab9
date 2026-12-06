// Shared rules for e-mails and passwords (used by registration, login and seed-admin).

export const BCRYPT_COST = 12;
export const MIN_PASSWORD_LENGTH = 8;
// bcrypt only looks at the first 72 BYTES of a password; the rest is silently ignored.
// Rather than let two different long passwords be "the same", we reject anything longer.
export const MAX_PASSWORD_BYTES = 72;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (email) => email.trim().toLowerCase();

/** Returns an array of problems (empty when the e-mail and password are acceptable). */
export function validateCredentials(email, password) {
  const problems = [];
  if (typeof email !== 'string') {
    problems.push('"email" must be a string');
  } else if (!EMAIL_PATTERN.test(email.trim()) || email.trim().length > 254) {
    problems.push('"email" must be a valid e-mail address');
  }
  if (typeof password !== 'string') {
    problems.push('"password" must be a string');
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`"password" must be at least ${MIN_PASSWORD_LENGTH} characters`);
  } else if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    problems.push(`"password" must be at most ${MAX_PASSWORD_BYTES} bytes (bcrypt ignores everything after that)`);
  }
  return problems;
}
