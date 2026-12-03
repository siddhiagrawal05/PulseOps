import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { refreshSession, setAccessToken, setAuthFailureHandler, subscribeToken } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => subscribeToken(setToken), []);

  useEffect(() => {
    setAuthFailureHandler(() => {
      setAccessToken(null);
      setUser(null);
    });
    refreshSession()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    if (res.data.data.twoFactorRequired) return { twoFactorRequired: true, challengeToken: res.data.data.challengeToken };
    setAccessToken(res.data.data.accessToken);
    setUser(res.data.data.user);
    return { user: res.data.data.user };
  }, []);

  const verifyTwoFactor = useCallback(async (challengeToken, code) => {
    const res = await api.post('/auth/2fa/verify', { challengeToken, code });
    setAccessToken(res.data.data.accessToken);
    setUser(res.data.data.user);
    return res.data.data;
  }, []);

  const refreshUser = useCallback(async () => {
    const res = await api.get('/auth/me');
    setUser(res.data.data);
    return res.data.data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const hasRole = useCallback((...roles) => Boolean(user && roles.includes(user.role)), [user]);

  const value = useMemo(
    () => ({ user, token, loading, login, verifyTwoFactor, refreshUser, logout, hasRole }),
    [user, token, loading, login, verifyTwoFactor, refreshUser, logout, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
