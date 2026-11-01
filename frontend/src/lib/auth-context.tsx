'use client';

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { API_BASE, AuthUser, Company, api } from './api';

function normalizeCompany(company: Company | null): Company | null {
  if (!company) return null;
  const raw = company as Company & { companyCode?: string; logoUrl?: string; company_code?: string; logo_url?: string };
  return {
    ...company,
    company_code: raw.company_code || raw.companyCode || '',
    logo_url: raw.logo_url || raw.logoUrl,
  };
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  company: Company | null;
  login: (token: string, user: AuthUser, company: Company) => void;
  logout: () => void;
  isLoading: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

function normalizeRole(role?: string) {
  return typeof role === 'string' ? role.toUpperCase() : '';
}

function normalizeUser(user: AuthUser | null): AuthUser | null {
  if (!user) return null;
  return { ...user, role: normalizeRole(user.role) };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      const stored = localStorage.getItem('auth');
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as { token: string; user: AuthUser; company: Company };
          const normalizedUser = normalizeUser(parsed.user);
          const normalizedCompany = normalizeCompany(parsed.company);
          setToken(parsed.token);
          setUser(normalizedUser);
          setCompany(normalizedCompany);

          if (parsed.token && normalizedCompany?.domain && normalizedUser) {
            try {
              const access = await api<{ role: string; permissions: string[] }>(
                `/${normalizedCompany.domain}/users/me`,
                { token: parsed.token }
              );
              if (!cancelled) {
                const refreshedUser = normalizeUser({
                  ...normalizedUser,
                  role: access.role,
                  permissions: access.permissions,
                });
                setUser(refreshedUser);
                localStorage.setItem('auth', JSON.stringify({
                  token: parsed.token,
                  user: refreshedUser,
                  company: normalizedCompany,
                }));
              }
            } catch (error) {
              console.warn('Unable to refresh the signed-in user access profile.', error);
            }
          }
        } catch {
          localStorage.removeItem('auth');
        }
      }
      if (!cancelled) setIsLoading(false);
    };

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let refreshing = false;
    const refreshAccess = async () => {
      if (refreshing) return;
      const stored = localStorage.getItem('auth');
      if (!stored) return;
      try {
        const parsed = JSON.parse(stored) as { token: string; user: AuthUser; company: Company };
        const normalizedCompany = normalizeCompany(parsed.company);
        if (!parsed.token || !normalizedCompany?.domain || !parsed.user) return;
        refreshing = true;
        const access = await api<{ role: string; permissions: string[] }>(
          `/${normalizedCompany.domain}/users/me`,
          { token: parsed.token }
        );
        const currentAuth = localStorage.getItem('auth');
        if (cancelled || !currentAuth || (JSON.parse(currentAuth) as { token?: string }).token !== parsed.token) return;
        const refreshedUser = normalizeUser({
          ...parsed.user,
          role: access.role,
          permissions: access.permissions,
        });
        setUser(refreshedUser);
        localStorage.setItem('auth', JSON.stringify({
          token: parsed.token,
          user: refreshedUser,
          company: normalizedCompany,
        }));
      } catch (error) {
        console.warn('Unable to refresh the signed-in user access profile.', error);
      } finally {
        refreshing = false;
      }
    };

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshAccess();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  const login = (newToken: string, newUser: AuthUser, newCompany: Company) => {
    const normalizedUser = normalizeUser(newUser);
    const normalizedCompany = normalizeCompany(newCompany);
    setToken(newToken);
    setUser(normalizedUser);
    setCompany(normalizedCompany);
    localStorage.setItem('auth', JSON.stringify({ token: newToken, user: normalizedUser, company: normalizedCompany }));
  };

  const logout = () => {
    const activeToken = token;
    if (activeToken) {
      void fetch(`${API_BASE}/analytics/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` },
        keepalive: true,
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setCompany(null);
    localStorage.removeItem('auth');
  };

  return (
    <AuthContext.Provider value={{ token, user, company, login, logout, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function useApi() {
  const { token } = useAuth();

  return useMemo(() => ({
    get: <T,>(path: string) => api<T>(path, { token }),
    post: <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body, token }),
    patch: <T,>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body, token }),
    put: <T,>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body, token }),
    delete: <T,>(path: string) => api<T>(path, { method: 'DELETE', token }),
  }), [token]);
}
