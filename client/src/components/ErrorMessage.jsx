/** Shows an error's main message and, for a 400 validation answer, its details. */
export default function ErrorMessage({ error }) {
  if (!error) return null;
  const details = error.details ?? [];
  return (
    <div className="error" role="alert">
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul>
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
