'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatCurrentYear } from '@/lib/date-format';
import { api } from '@/lib/api';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
} from 'lucide-react';

export default function ForgotPasswordPage() {
  const [companyDomain, setCompanyDomain] = useState('');
  const [loginId, setLoginId] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setTempPassword('');
    setLoading(true);

    try {
      const data = await api<{ temporaryPassword: string }>('/password/forgot', {
        method: 'POST',
        body: { companyDomain, loginId },
      });
      setTempPassword(data.temporaryPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback: select the text
    }
  };

  return (
    <div className="fp-shell">
      {/* background blobs */}
      <div className="fp-blob fp-blob-1" aria-hidden="true" />
      <div className="fp-blob fp-blob-2" aria-hidden="true" />

      <div className="fp-card">
        {/* icon */}
        <div className="fp-icon-wrap">
          <KeyRound size={22} />
        </div>

        <h1 className="fp-title">Reset your password</h1>
        <p className="fp-subtitle">
          Enter your company domain and account ID. We'll generate a
          temporary password you can use to sign in.
        </p>

        {tempPassword ? (
          /* ── success state ── */
          <div className="fp-success">
            <div className="fp-success-header">
              <CheckCircle2 size={18} className="fp-success-icon" />
              <span>Temporary password generated</span>
            </div>
            <p className="fp-success-note">
              Copy the password below and use it to log in. You'll be
              prompted to set a new password on your next sign-in.
            </p>
            <div className="fp-temp-pw-row">
              <code className="fp-temp-pw">{tempPassword}</code>
              <button
                type="button"
                className="fp-copy-btn"
                onClick={handleCopy}
                aria-label="Copy temporary password"
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <Link href="/login" className="fp-back-btn fp-back-btn--primary">
              Go to Login
              <ArrowRight size={15} />
            </Link>
          </div>
        ) : (
          /* ── form state ── */
          <form onSubmit={handleSubmit} className="fp-form" noValidate>
            {error && (
              <div className="fp-error" role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            <div className="fp-field">
              <label htmlFor="companyDomain">Company Domain</label>
              <input
                id="companyDomain"
                type="text"
                value={companyDomain}
                onChange={(e) => setCompanyDomain(e.target.value)}
                placeholder="e.g. acmecorp"
                autoComplete="off"
                required
              />
              <span className="fp-field-hint">.nexora.io</span>
            </div>

            <div className="fp-field">
              <label htmlFor="loginId">Intern ID / Employee ID / Email</label>
              <input
                id="loginId"
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="e.g. ACME-INT-000001 or you@company.com"
                autoComplete="username"
                required
              />
            </div>

            <button type="submit" className="fp-submit-btn" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner" aria-hidden="true" />
                  Resetting…
                </>
              ) : (
                <>
                  Reset Password
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>
        )}

        {!tempPassword && (
          <Link href="/login" className="fp-back-link">
            <ArrowLeft size={13} />
            Back to Login
          </Link>
        )}

        <div className="fp-footer">
          <span>© {formatCurrentYear()} NEXORA. All rights reserved.</span>
        </div>
      </div>
    </div>
  );
}
