'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError, LoginResponse } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useLoginSecurity } from '@/lib/use-login-security';
import { CaptchaWidget } from '@/components/CaptchaWidget';
import { formatCurrentYear } from '@/lib/date-format';
import {
  ArrowRight,
  Eye,
  EyeOff,
  LogIn,
  ShieldCheck,
  Users,
  BarChart3,
  AlertCircle,
} from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [securityLoginId, setSecurityLoginId] = useState('');
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const { config: securityConfig, captchaToken, setCaptchaToken, captchaResetKey, resetCaptcha } = useLoginSecurity('company', securityLoginId);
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
      const data = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { loginId, password, captchaToken },
      });
      login(data.token, data.user, data.company);
      router.replace(data.user.mustChangePassword
        ? `/${data.company.domain}/change-password`
        : `/${data.company.domain}/dashboard`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CAPTCHA_REQUIRED') {
        setCaptchaRequired(true);
        resetCaptcha();
        return;
      }
      resetCaptcha();
      setError(err instanceof Error ? err.message : 'Login failed. Please check your credentials.');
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
                <linearGradient id="lg-login" x1="0%" x2="100%" y1="0%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#dbeafe" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="58" fill="rgba(15,23,42,0.0)" />
              <path d="M28 88V28H42L60 60L78 28H92V88H78V54L63 76H57L42 54V88H28Z" fill="url(#lg-login)" />
              <path d="M84 32H102V46H84V32Z" fill="#f4bf2d" />
              <path d="M84 54H102V68H84V54Z" fill="#f4bf2d" opacity="0.8" />
            </svg>
          </span>
          <span>nexora</span>
        </div>

        {/* photo */}
        <div className="login-photo-frame">
          <div className="login-photo" />
          <div className="login-hero-copy">
            <h2>Manage your workforce, effortlessly.</h2>
            <p>
              Track attendance, tasks, and performance — all in one
              intelligent dashboard built for modern teams.
            </p>
          </div>
        </div>

        {/* feature pills */}
        <div className="login-features">
          <span className="login-feature-pill">
            <Users size={12} />
            Intern Management
          </span>
          <span className="login-feature-pill">
            <BarChart3 size={12} />
            Real-time Analytics
          </span>
          <span className="login-feature-pill">
            <ShieldCheck size={12} />
            Role-based Access
          </span>
        </div>
      </aside>

      {/* ── RIGHT: form panel ── */}
      <main className="login-form-panel">
        <div className="login-form-card">

          {/* badge */}
          <div className="login-form-badge">
            <div className="login-form-badge-icon">
              <LogIn size={15} />
            </div>
            <span className="login-form-badge-label">Company Portal</span>
          </div>

          <h1>Welcome back</h1>
          <p className="login-subtitle">Sign in to your workspace to continue.</p>

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            {error && (
              <div className="login-error" role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="loginId">Username or Email</label>
              <input
                id="loginId"
                type="text"
                value={loginId}
                placeholder="you@company.com"
                autoComplete="username"
                required
                onBlur={() => setSecurityLoginId(loginId.trim())}
                onChange={(event) => {
                  setLoginId(event.target.value);
                  setSecurityLoginId('');
                  setCaptchaRequired(false);
                  resetCaptcha();
                }}
              />
            </div>

            <div className="form-group">
              <div className="form-group-footer">
                <label htmlFor="password">Password</label>
                <Link href="/forgot-password" className="forgot-link">Forgot password?</Link>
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

            {(securityConfig?.captchaEnabled || captchaRequired) && (
              <CaptchaWidget
                resetKey={captchaResetKey}
                onToken={setCaptchaToken}
                loginId={securityLoginId || loginId.trim()}
              />
            )}

            <button type="submit" className="login-submit-btn" disabled={loading}>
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
            <Link href="/register" className="login-register-link">
              Don&apos;t have a company account?{' '}
              <span>Register your company</span>
            </Link>
          </div>

          <div className="login-admin-link">
            <Link href="/admin-login">
              <ShieldCheck size={13} />
              Platform admin login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
