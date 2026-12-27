'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, LoginResponse } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useLoginSecurity } from '@/lib/use-login-security';
import { CaptchaWidget } from '@/components/CaptchaWidget';
import { formatCurrentYear } from '@/lib/date-format';
import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  Lock,
  Server,
  Activity,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { config: securityConfig, captchaToken, setCaptchaToken, captchaResetKey, resetCaptcha, loading: securityLoading } = useLoginSecurity('platform');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api<LoginResponse>('/auth/admin-login', {
        method: 'POST',
        body: { loginId, password, captchaToken },
      });
      login(data.token, data.user, data.company);
      router.replace(data.user.mustChangePassword
        ? `/${data.company.domain}/change-password`
        : `/${data.company.domain}/super-admin`);
    } catch (err) {
      resetCaptcha();
      setError(err instanceof Error ? err.message : 'Admin login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      {/* ── LEFT: visual panel ── */}
      <aside className="login-visual-panel">
        {/* brand */}
        <div className="login-brand">
          <span className="brand-mark" aria-label="NEXORA logo">
            <svg viewBox="0 0 120 120" role="img" aria-hidden="true">
              <defs>
                <linearGradient id="lg-admin" x1="0%" x2="100%" y1="0%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#ede9fe" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="58" fill="rgba(15,23,42,0.0)" />
              <path d="M28 88V28H42L60 60L78 28H92V88H78V54L63 76H57L42 54V88H28Z" fill="url(#lg-admin)" />
              <path d="M84 32H102V46H84V32Z" fill="#a78bfa" />
              <path d="M84 54H102V68H84V54Z" fill="#a78bfa" opacity="0.8" />
            </svg>
          </span>
          <span>nexora</span>
        </div>

        {/* photo */}
        <div className="login-photo-frame">
          <div
            className="login-photo"
            style={{
              backgroundImage:
                "linear-gradient(180deg, rgba(15,23,42,0.35) 0%, rgba(91,33,182,0.55) 100%), url('https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1400&q=80')",
            }}
          />
          <div className="login-hero-copy">
            <h2>Platform Administration</h2>
            <p>
              Manage companies, monitor system health, and configure
              platform-wide settings from a single secure interface.
            </p>
          </div>
        </div>

        {/* feature pills */}
        <div className="login-features">
          <span className="login-feature-pill">
            <Server size={12} />
            Multi-tenant Control
          </span>
          <span className="login-feature-pill">
            <Activity size={12} />
            System Monitoring
          </span>
          <span className="login-feature-pill">
            <Lock size={12} />
            Restricted Access
          </span>
        </div>
      </aside>

      {/* ── RIGHT: form panel ── */}
      <main className="login-form-panel">
        <div className="login-form-card">

          {/* badge */}
          <div className="login-form-badge">
            <div className="login-form-badge-icon admin">
              <ShieldCheck size={15} />
            </div>
            <span className="login-form-badge-label">Platform Admin</span>
          </div>

          <h1>Admin Access</h1>
          <p className="login-subtitle">
            Restricted to authorised platform administrators only.
          </p>

          <form onSubmit={handleSubmit} className="login-form admin" noValidate>
            {error && (
              <div className="login-error" role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="loginId">Email or Employee ID</label>
              <input
                id="loginId"
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="admin@nexora.io"
                autoComplete="username"
                required
              />
            </div>

            {securityConfig?.captchaEnabled && (
              <CaptchaWidget resetKey={captchaResetKey} onToken={setCaptchaToken} scope="platform" />
            )}

            <div className="form-group">
              <div className="form-group-footer">
                <label htmlFor="password">Password</label>
                <Link href="/forgot-password" className="forgot-link" style={{ color: '#7c3aed' }}>
                  Forgot password?
                </Link>
              </div>
              <div className="form-input-wrap">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="has-toggle"
                  required
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button type="submit" className="login-submit-btn admin" disabled={loading || securityLoading}>
              {loading ? (
                <>
                  <span className="login-spinner" aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>

          {/* footer */}
          <div className="login-footer">
            <div className="login-footer-links">
              <Link href="#">nexora.io</Link>
              <span>•</span>
              <Link href="/privacy-policy">Privacy Policy</Link>
              <span>•</span>
              <Link href="/terms">Terms</Link>
            </div>
            <div className="login-copyright">© {formatCurrentYear()} NEXORA. All rights reserved.</div>
          </div>

          <div className="login-bottom-link">
            <Link href="/login" className="login-back-link">
              <ArrowLeft size={13} />
              Back to company login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
