'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, LoginResponse } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { ArrowRight, ShieldCheck } from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const data = await api<LoginResponse>('/auth/admin-login', {
        method: 'POST',
        body: { loginId, password },
      });
      login(data.token, data.user, data.company);
      router.push(`/${data.company.domain}/super-admin`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <aside className="login-visual-panel">
        <div className="login-brand">
          <span className="brand-mark" aria-label="NEXORA logo">
            <svg viewBox="0 0 120 120" role="img" aria-hidden="true">
              <defs>
                <linearGradient id="nexoraBrand" x1="0%" x2="100%" y1="0%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#dbeafe" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="58" fill="rgba(15,23,42,0.96)" />
              <path d="M28 88V28H42L60 60L78 28H92V88H78V54L63 76H57L42 54V88H28Z" fill="url(#nexoraBrand)" />
              <path d="M84 32H102V46H84V32Z" fill="#f4bf2d" />
              <path d="M84 54H102V68H84V54Z" fill="#f4bf2d" opacity="0.8" />
            </svg>
          </span>
          <span>nexora</span>
        </div>
        <div className="login-photo-frame">
          <div className="login-photo" />
        </div>
      </aside>

      <div className="top-user-badge">
        <div className="user-badge-avatar">A</div>
      </div>

      <main className="login-form-panel">
        <div className="login-form-card">
          <div className="login-avatar">
            <ShieldCheck className="h-6 w-6" />
          </div>

          <h1>Platform Admin</h1>

          <form onSubmit={handleSubmit} className="login-form">
            {error && <div className="login-error">{error}</div>}

            <div className="form-group">
              <label htmlFor="loginId">Email or Employee ID</label>
              <input
                id="loginId"
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="Email or employee ID"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                required
              />
            </div>

            <button type="submit" disabled={loading}>
              {loading ? 'Signing in...' : 'Next'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="login-terms">
            By logging in you agree to our{' '}
            <Link href="#">End User License Agreement</Link>
          </p>

          <p className="login-security">
            We know that keeping your data secure and safe is important. Learn more about our{' '}
            <Link href="#">Security</Link>
          </p>

          <div className="login-meta">Version 1.0.0</div>

          <div className="login-footer-links">
            <Link href="#">nexora.io</Link>
            <span>•</span>
            <Link href="#">Privacy Policy</Link>
          </div>

          <div className="login-copyright">Copyright © 2026 NEXORA | All rights reserved</div>

          <div className="login-bottom-link">
            <Link href="/login">Back to company login</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
