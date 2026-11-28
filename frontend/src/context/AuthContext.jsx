import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { setUnauthorizedHandler } from '../services/apiClient.js';
import * as authApi from '../services/authApi.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authMessage, setAuthMessage] = useState(null);

  const checkSession = useCallback(async () => {
    setLoading(true);
    try {
      const data = await authApi.getCurrentUser();
      setUser(data.user);
      setAuthMessage(null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    setUnauthorizedHandler((err) => {
      setUser(null);
      setAuthMessage(err?.message || 'Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await authApi.login(email, password);
    setUser(data.user);
    setAuthMessage(null);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      setAuthMessage(null);
    }
  }, []);

  const value = {
    user,
    loading,
    authMessage,
    isAuthenticated: Boolean(user),
    isAdmin: user?.role === 'admin',
    canPromote: user?.role === 'admin' || user?.role === 'promoter',
    login,
    logout,
    refreshSession: checkSession
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
