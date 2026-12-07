import { useState } from 'react';
import ErrorMessage from './ErrorMessage.jsx';

/**
 * Lists the authors and adds a new one (any signed-in user).
 * Only an administrator sees the Edit / Delete buttons; this just mirrors the server's rule
 * (a non-admin request that is sent anyway gets the server's 403 message, shown below).
 */
export default function AuthorsPanel({ authors, isAdmin, submitting, error, onAdd, onUpdate, onDelete }) {
  const [name, setName] = useState('');
  const [born, setBorn] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    const saved = await onAdd({
      name,
      ...(born.trim() !== '' && { born: Number(born) }),
    });
    if (saved) {
      setName('');
      setBorn('');
    }
  };

  const startEditing = (author) => {
    setEditingId(author.id);
    setEditName(author.name);
  };

  const saveEdit = async (author) => {
    const saved = await onUpdate(author, { name: editName });
    if (saved) setEditingId(null);
  };

  return (
    <section className="panel" aria-label="Authors">
      <h2>Authors</h2>
      <ul className="authors">
        {authors.map((author) => (
          <li key={author.id}>
            {editingId === author.id ? (
              <>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} aria-label="Author name" />
                <span className="author-buttons">
                  <button type="button" disabled={submitting} onClick={() => saveEdit(author)}>Save</button>
                  <button type="button" disabled={submitting} onClick={() => setEditingId(null)}>Cancel</button>
                </span>
              </>
            ) : (
              <>
                <span>
                  {author.name}
                  {author.born !== undefined && <small> (born {author.born})</small>}
                </span>
                {isAdmin && (
                  <span className="author-buttons">
                    <button type="button" disabled={submitting} onClick={() => startEditing(author)}>Edit</button>
                    <button type="button" className="danger" disabled={submitting} onClick={() => onDelete(author)}>
                      Delete
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
        {authors.length === 0 && <li>No authors yet. Add one to be able to add books.</li>}
      </ul>
      <form className="book-form" onSubmit={handleSubmit} noValidate>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Born (optional)
          <input type="number" value={born} onChange={(e) => setBorn(e.target.value)} />
        </label>
        <ErrorMessage error={error} />
        <button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Add author'}</button>
      </form>
    </section>
  );
}
