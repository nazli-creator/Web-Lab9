export default function Pagination({ page, totalPages, total, disabled, onPageChange }) {
  return (
    <nav className="pagination" aria-label="Pages">
      <button type="button" disabled={disabled || page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </button>
      <span>
        Page {page} of {totalPages} ({total} {total === 1 ? 'book' : 'books'})
      </span>
      <button type="button" disabled={disabled || page >= totalPages} onClick={() => onPageChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}
