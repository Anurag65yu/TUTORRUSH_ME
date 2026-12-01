import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  clearSession,
  getAccessToken,
  getRefreshToken,
  saveSession,
} from '../services/api.js';
import { clearCurrentLocation } from '../services/location.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(async () => {
    const refreshToken = getRefreshToken();
    try {
      if (refreshToken) await api.post('/auth/logout', { refreshToken });
    } finally {
      clearSession();
      clearCurrentLocation();
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      if (!getAccessToken() && !getRefreshToken()) {
        if (active) setLoading(false);
        return;
      }

      try {
        const { data } = await api.get('/auth/me');
        if (active) setUser(data.user);
      } catch {
        clearSession();
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    const handleSessionExpired = () => {
      if (active) setUser(null);
    };

    window.addEventListener('tutorrush:session-expired', handleSessionExpired);
    restoreSession();

    return () => {
      active = false;
      window.removeEventListener('tutorrush:session-expired', handleSessionExpired);
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const { data } = await api.post('/auth/login', credentials);
    saveSession(data);
    setUser(data.user);
    return data.user;
  }, []);

  const loginWithGoogle = useCallback(async ({ credential, mode = 'login', role } = {}) => {
    const { data } = await api.post('/auth/google', { credential, mode, role });
    saveSession(data);
    setUser(data.user);
    return data.user;
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    login,
    loginWithGoogle,
    logout,
    setUser,
  }), [loading, login, loginWithGoogle, logout, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
