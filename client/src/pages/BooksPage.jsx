import { useEffect, useState } from 'react';
import * as booksApi from '../api/books.js';
import * as authorsApi from '../api/authors.js';
import { PAGE_SIZE } from '../constants.js';
import { useAuth } from '../AuthContext.jsx';
import Filters from '../components/Filters.jsx';
import BookList from '../components/BookList.jsx';
import BookForm from '../components/BookForm.jsx';
import StatsPanel from '../components/StatsPanel.jsx';
import AuthorsPanel from '../components/AuthorsPanel.jsx';
import Pagination from '../components/Pagination.jsx';
import ErrorMessage from '../components/ErrorMessage.jsx';

const INITIAL_FILTERS = { q: '', genre: '', author: '', read: '', sort: '', order: 'asc', page: 1 };

export default function BooksPage() {
  const { user, logout } = useAuth();
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [books, setBooks] = useState([]);
  const [total, setTotal] = useState(0); // matching books for the current filter (X-Total-Count)
  const [authors, setAuthors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [authorsError, setAuthorsError] = useState(null);
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false); // a change request is in progress
  const [formError, setFormError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [authorFormError, setAuthorFormError] = useState(null);
  // Incremented after every successful change: refetches the list, authors AND statistics.
  const [refreshKey, setRefreshKey] = useState(0);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Load the list from the server whenever a control changes. The cleanup aborts
  // the previous request so a slow, stale response can never overwrite a newer one.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    booksApi
      .listBooks({ ...filters, limit: PAGE_SIZE }, controller.signal)
      .then(({ books: pageBooks, total: matching }) => {
        const lastPage = Math.max(1, Math.ceil(matching / PAGE_SIZE));
        if (filters.page > lastPage) {
          // The page no longer exists (e.g. its last book was deleted): go back, never stay on an empty page.
          setFilters((previous) => ({ ...previous, page: lastPage }));
          return;
        }
        setBooks(pageBooks);
        setTotal(matching);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return; // replaced by a newer request
        setError(err);
        setLoading(false);
      });
    return () => controller.abort();
  }, [filters, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    setAuthorsError(null);
    authorsApi
      .listAuthors(controller.signal)
      .then(setAuthors)
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setAuthorsError(err);
      });
    return () => controller.abort();
  }, [refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    setStatsError(null);
    booksApi
      .getStats(controller.signal)
      .then(setStats)
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setStatsError(err);
      });
    return () => controller.abort();
  }, [refreshKey]);

  // Runs a change request; the screen is updated only after the server confirmed it.
  // Returns true on success.
  const runChange = async (request, setErrorState) => {
    setBusy(true);
    setErrorState(null);
    try {
      await request();
      setRefreshKey((key) => key + 1);
      return true;
    } catch (err) {
      setErrorState(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const clearErrors = () => {
    setFormError(null);
    setActionError(null);
    setAuthorFormError(null);
  };

  const handleSubmit = async (data) => {
    setActionError(null);
    const saved = await runChange(
      () => (editing ? booksApi.replaceBook(editing.id, data) : booksApi.createBook(data)),
      setFormError,
    );
    if (saved && editing) setEditing(null);
    return saved;
  };

  const handleToggleRead = (book) => {
    clearErrors();
    // Marking a book unread also clears its rating (a rating needs read = true).
    const changes = book.read ? { read: false, rating: null } : { read: true };
    return runChange(() => booksApi.updateBook(book.id, changes), setActionError);
  };

  const handleRate = (book, rating) => {
    clearErrors();
    return runChange(() => booksApi.updateBook(book.id, { rating }), setActionError);
  };

  const handleDelete = async (book) => {
    if (!window.confirm(`Delete "${book.title}"?`)) return;
    clearErrors();
    const deleted = await runChange(() => booksApi.deleteBook(book.id), setActionError);
    if (!deleted) return;
    if (editing?.id === book.id) setEditing(null);
    // Deleted the last book of a page: go back one page instead of showing an empty one.
    if (books.length === 1 && filters.page > 1) {
      setFilters((previous) => ({ ...previous, page: previous.page - 1 }));
    }
  };

  const handleEdit = (book) => {
    clearErrors();
    setEditing(book);
  };

  const handleAddAuthor = (data) => {
    clearErrors();
    return runChange(() => authorsApi.createAuthor(data), setAuthorFormError);
  };

  // Administrators only (the buttons are hidden for everyone else; the server enforces the rule).
  const handleUpdateAuthor = (author, changes) => {
    clearErrors();
    return runChange(() => authorsApi.updateAuthor(author.id, changes), setAuthorFormError);
  };

  const handleDeleteAuthor = async (author) => {
    if (!window.confirm(`Delete author "${author.name}"?`)) return;
    clearErrors();
    // A 409 (the author still has books) is shown with the server's message.
    const deleted = await runChange(() => authorsApi.deleteAuthor(author.id), setAuthorFormError);
    if (deleted && filters.author === author.id) {
      setFilters((previous) => ({ ...previous, author: '', page: 1 }));
    }
  };

  return (
    <main>
      <header className="app-header">
        <h1>Reading List</h1>
        <div className="session">
          <span>
            Signed in as <strong>{user.email}</strong> ({user.role})
          </span>
          <button type="button" onClick={logout}>Log out</button>
        </div>
      </header>
      <div className="layout">
        <div className="main-column">
          <Filters filters={filters} authors={authors} onChange={setFilters} />
          <ErrorMessage error={actionError} />
          <ErrorMessage error={authorsError} />
          <BookList
            books={books}
            loading={loading}
            error={error}
            busy={busy}
            onToggleRead={handleToggleRead}
            onRate={handleRate}
            onEdit={handleEdit}
            onDelete={handleDelete}
          />
          {!error && (
            <Pagination
              page={filters.page}
              totalPages={totalPages}
              total={total}
              disabled={loading}
              onPageChange={(page) => setFilters((previous) => ({ ...previous, page }))}
            />
          )}
        </div>
        <aside className="side-column">
          <BookForm
            key={editing ? `edit-${editing.id}` : 'new'}
            book={editing}
            authors={authors}
            submitting={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => {
              setEditing(null);
              setFormError(null);
            }}
          />
          <AuthorsPanel
            authors={authors}
            isAdmin={user.role === 'admin'}
            submitting={busy}
            error={authorFormError}
            onAdd={handleAddAuthor}
            onUpdate={handleUpdateAuthor}
            onDelete={handleDeleteAuthor}
          />
          <StatsPanel stats={stats} error={statsError} />
        </aside>
      </div>
    </main>
  );
}
