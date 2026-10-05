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
    const stored = localStorage.getItem('auth');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        setToken(parsed.token);
        setUser(normalizeUser(parsed.user));
        setCompany(normalizeCompany(parsed.company));
      } catch {
        localStorage.removeItem('auth');
      }
    }
    setIsLoading(false);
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
