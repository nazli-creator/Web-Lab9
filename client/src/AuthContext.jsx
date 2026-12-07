import { createContext, useContext, useEffect, useState } from 'react';
import * as authApi from './api/auth.js';
import { setToken, setUnauthorizedHandler } from './api/request.js';

const STORAGE_KEY = 'readinglist.session';

/** Reads the saved session. It holds ONLY { token, user }; the password is never stored. */
function readStoredSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved.token === 'string' && saved.user) {
      return { token: saved.token, user: saved.user };
    }
  } catch {
    // corrupted value: treat as "no session"
  }
  return null;
}

// Runs when this module is first imported, i.e. BEFORE React renders anything: the token is
// already in the request helper when the first page effect sends its first request, even
// though child effects run before the effects of this provider.
const initialSession = readStoredSession();
setToken(initialSession?.token ?? null);

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(initialSession);
  const [notice, setNotice] = useState(null); // e.g. "Your session has expired"

  const endSession = () => {
    setToken(null);
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  // When the API rejects a token we sent, log out and explain why. Idempotent: several
  // requests of one page may fail with 401 at the same time.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      endSession();
      setNotice('Your session has expired. Please log in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = async (email, password) => {
    const { token, user } = await authApi.login(email, password);
    setToken(token);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
    setSession({ token, user });
    setNotice(null);
    return user;
  };

  // Registration creates the account, then logs in with the same credentials.
  const register = async (email, password) => {
    await authApi.register(email, password);
    return login(email, password);
  };

  const logout = () => {
    endSession();
    setNotice(null);
  };

  const value = {
    user: session?.user ?? null,
    token: session?.token ?? null,
    notice,
    login,
    register,
    logout,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
