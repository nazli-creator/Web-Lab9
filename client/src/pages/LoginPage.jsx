import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import ErrorMessage from '../components/ErrorMessage.jsx';

/** One page, two modes (log in / create account). Shows the server's error messages. */
export default function LoginPage() {
  const { user, notice, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Where to go after a successful login: the page the visitor originally asked for.
  const destination = location.state?.from?.pathname ?? '/';

  if (user) return <Navigate to={destination} replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await (mode === 'login' ? login(email, password) : register(email, password));
      setPassword(''); // never keep the password around longer than needed
      navigate(destination, { replace: true });
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  };

  const switchMode = () => {
    setMode((current) => (current === 'login' ? 'register' : 'login'));
    setError(null);
  };

  return (
    <main className="auth-page">
      <h1>Reading List</h1>
      <form className="panel book-form" onSubmit={handleSubmit} noValidate>
        <h2>{mode === 'login' ? 'Log in' : 'Create an account'}</h2>
        {notice && <p className="notice" role="status">{notice}</p>}
        <label>
          Email
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {mode === 'register' && <small>At least 8 characters (and at most 72 bytes).</small>}
        <ErrorMessage error={error} />
        <button type="submit" disabled={submitting}>
          {submitting ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Register'}
        </button>
        <button type="button" className="link" disabled={submitting} onClick={switchMode}>
          {mode === 'login' ? 'No account yet? Register' : 'Already registered? Log in'}
        </button>
      </form>
    </main>
  );
}
