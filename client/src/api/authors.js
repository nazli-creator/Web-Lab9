import { request } from './request.js';

export function listAuthors(signal) {
  return request('/api/authors', { signal });
}

export function createAuthor(author) {
  return request('/api/authors', { method: 'POST', body: author });
}

export function deleteAuthor(id) {
  return request(`/api/authors/${id}`, { method: 'DELETE' });
}

export function updateAuthor(id, changes) {
  return request(`/api/authors/${id}`, { method: 'PATCH', body: changes });
}
