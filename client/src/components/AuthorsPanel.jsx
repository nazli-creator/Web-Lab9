import { useState } from 'react';
import ErrorMessage from './ErrorMessage.jsx';

/** Lists the authors, adds a new one and deletes one (the server answers 409 if it has books). */
export default function AuthorsPanel({ authors, submitting, error, onAdd, onDelete }) {
  const [name, setName] = useState('');
  const [born, setBorn] = useState('');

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

  return (
    <section className="panel" aria-label="Authors">
      <h2>Authors</h2>
      <ul className="authors">
        {authors.map((author) => (
          <li key={author.id}>
            <span>
              {author.name}
              {author.born !== undefined && <small> (born {author.born})</small>}
            </span>
            <button type="button" className="danger" disabled={submitting} onClick={() => onDelete(author)}>
              Delete
            </button>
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
