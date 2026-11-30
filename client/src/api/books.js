import { request, requestWithHeaders, buildQuery } from './request.js';

/** Returns { books, total }; the total (before paging) comes from the X-Total-Count header. */
export async function listBooks(params, signal) {
  const { data, headers } = await requestWithHeaders(`/api/books${buildQuery(params)}`, { signal });
  return { books: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
}

export function createBook(book) {
  return request('/api/books', { method: 'POST', body: book });
}

export function replaceBook(id, book) {
  return request(`/api/books/${id}`, { method: 'PUT', body: book });
}

export function updateBook(id, changes) {
  return request(`/api/books/${id}`, { method: 'PATCH', body: changes });
}

export function deleteBook(id) {
  return request(`/api/books/${id}`, { method: 'DELETE' });
}

export function getStats(signal) {
  return request('/api/stats', { signal });
}
