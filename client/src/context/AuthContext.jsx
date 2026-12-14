import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLanguage, translate } from '../i18n/index.jsx';
import { api, setUnauthorizedHandler, tokenStore } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));
  const [sessionMessage, setSessionMessage] = useState('');

  const logout = useCallback((message = '') => {
    tokenStore.clear();
    setUser(null);
    setSessionMessage(message);
  }, []);

  // Any 401 from the API (expired or revoked JWT) logs the user out; routes then redirect to /auth.
  useEffect(() => {
    setUnauthorizedHandler((message) => logout(message || translate('errors.sessionExpired')));
  }, [logout]);

  useEffect(() => {
    if (!tokenStore.get()) return;
    api.get('/auth/me')
      .then(({ user }) => setUser(user))
      // Only an invalid/expired token logs the user out; a network error keeps the session.
      .catch((error) => { if (error.status === 401) tokenStore.clear(); })
      .finally(() => setLoading(false));
  }, []);

  const applySession = useCallback(({ token, user }) => {
    tokenStore.set(token);
    setUser(user);
    setSessionMessage('');
  }, []);

  const login = useCallback(async (email, password) => {
    applySession(await api.post('/auth/login', { email, password }));
  }, [applySession]);

  const register = useCallback(async (data) => {
    // The language chosen before registering becomes the account's language.
    applySession(await api.post('/auth/register', { ...data, language: getLanguage() }));
  }, [applySession]);

  const logoutEverywhere = useCallback(async () => {
    await api.post('/auth/logout-all');
    logout(translate('errors.signedOutEverywhere'));
  }, [logout]);

  const value = useMemo(
    () => ({ user, setUser, loading, login, register, logout, logoutEverywhere, sessionMessage }),
    [user, loading, login, register, logout, logoutEverywhere, sessionMessage],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
