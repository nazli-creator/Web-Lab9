// The shared request helper used by api/books.js and api/authors.js.
// It is the ONLY place in the client that calls fetch or reads import.meta.env.

const BASE_URL = import.meta.env.VITE_API_URL;

// The session's token lives here (set by AuthContext), so every request can send it
// without any component having to know about headers.
let token = null;
let onUnauthorized = null;

export function setToken(value) {
  token = value;
}

/** Registers the function called when the API answers 401 for a request that carried a token. */
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

/** An error answered by the server: keeps the status and the validation details. */
export class ApiError extends Error {
  constructor(message, { status, details = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * - sets Content-Type only when there is a body
 * - sends "Authorization: Bearer <token>" when a token exists
 * - on a 401 for a request that carried a token, calls the unauthorized handler (log out)
 * - checks response.ok and turns the server's { error, details } into an ApiError
 * - returns { data, headers }; data is null for 204 (no body to parse)
 */
export async function requestWithHeaders(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const sentToken = token; // remember which token this request used
  if (sentToken) headers.Authorization = `Bearer ${sentToken}`;

  const options = { method, signal };
  if (Object.keys(headers).length > 0) options.headers = headers;
  if (body !== undefined) options.body = JSON.stringify(body);

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, options);
  } catch (err) {
    if (err.name === 'AbortError') throw err; // cancelled on purpose: let callers recognise it
    throw new ApiError('Cannot reach the server. Is it running, and is CORS configured for this origin?');
  }

  if (response.status === 204) return { data: null, headers: response.headers };

  let data = null;
  try {
    data = await response.json();
  } catch {
    // body was not JSON; fall through to the generic message below
  }

  if (response.status === 401 && sentToken && onUnauthorized) {
    onUnauthorized(); // the token was rejected (expired, tampered, user deleted): end the session
  }

  if (!response.ok) {
    throw new ApiError(data?.error ?? `Request failed with status ${response.status}`, {
      status: response.status,
      details: Array.isArray(data?.details) ? data.details : [],
    });
  }
  return { data, headers: response.headers };
}

export async function request(path, options) {
  const { data } = await requestWithHeaders(path, options);
  return data;
}

/** Builds "?a=1&b=2" safely (URLSearchParams encodes values); empty values are skipped. */
export function buildQuery(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value !== undefined && value !== null) {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}
