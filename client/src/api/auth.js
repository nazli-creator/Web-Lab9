import { request } from './request.js';

/** Resolves to { token, user }. */
export function login(email, password) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

/** Resolves to the new user (the API never returns a hash). Registration does not log in. */
export function register(email, password) {
  return request('/api/auth/register', { method: 'POST', body: { email, password } });
}

export function getMe(signal) {
  return request('/api/me', { signal });
}
