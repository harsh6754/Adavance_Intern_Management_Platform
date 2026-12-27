'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, Wrench } from 'lucide-react';
import { api, LoginResponse } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useLoginSecurity } from '@/lib/use-login-security';
import { CaptchaWidget } from '@/components/CaptchaWidget';

export default function MaintenanceAdminLoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { config: securityConfig, captchaToken, setCaptchaToken, captchaResetKey, resetCaptcha, loading: securityLoading } = useLoginSecurity('platform');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const response = await api<LoginResponse>('/auth/admin-login', {
        method: 'POST',
        body: { loginId, password, captchaToken },
      });
      if (response.user.role !== 'PLATFORM_ADMIN') {
        setError('Only Platform Admin accounts can access this portal.');
        return;
      }
      login(response.token, response.user, response.company);
      router.replace(response.user.mustChangePassword
        ? `/${response.company.domain}/change-password`
        : '/platform-maintenance');
    } catch (loginError) {
      resetCaptcha();
      setError(loginError instanceof Error ? loginError.message : 'Sign-in failed. Check your credentials and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.9fr)]">
      <section className="relative hidden min-h-screen overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px)', backgroundSize: '36px 36px' }} />
        <div className="relative flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-500 text-slate-950"><Wrench className="h-5 w-5" /></span><div><p className="font-semibold">Platform Operations</p><p className="text-xs text-slate-400">Maintenance Control</p></div></div>
        <div className="relative max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-300">Centralized service control</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight">One planned window.<br />Every portal informed.</h1>
          <p className="mt-4 max-w-lg text-base leading-7 text-slate-300">Schedule system maintenance across intern, employee, company admin, and platform experiences from a single protected workspace.</p>
          <div className="mt-8 grid max-w-md grid-cols-2 gap-3 text-sm text-slate-300"><span className="rounded-lg border border-white/10 bg-white/5 p-3">UTC-backed schedules</span><span className="rounded-lg border border-white/10 bg-white/5 p-3">Automatic activation</span><span className="rounded-lg border border-white/10 bg-white/5 p-3">Module targeting</span><span className="rounded-lg border border-white/10 bg-white/5 p-3">Audited changes</span></div>
        </div>
        <p className="relative text-xs text-slate-500">Restricted to authorized Platform Administrators</p>
      </section>

      <section className="flex min-h-screen items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-7 flex items-center gap-3 lg:hidden"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-100 text-teal-900"><Wrench className="h-5 w-5" /></span><div><p className="font-semibold text-slate-900">Platform Operations</p><p className="text-xs text-slate-500">Maintenance Control</p></div></div>
          <span className="inline-flex items-center gap-2 rounded-md bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900"><ShieldCheck className="h-4 w-4" />Platform Admin only</span>
          <h2 className="mt-5 text-2xl font-semibold text-slate-950">Sign in to maintenance control</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">Use your existing Platform Admin credentials. Company administrators and other roles are not allowed.</p>

          <form onSubmit={submit} className="mt-7 space-y-5">
            {error && <div role="alert" className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
            <label className="block text-sm font-medium text-slate-700">Email or employee ID<input autoComplete="username" required value={loginId} onChange={(event) => setLoginId(event.target.value)} className="input-field mt-1.5" placeholder="admin@company.com" /></label>
            <label className="block text-sm font-medium text-slate-700">Password
              <span className="relative mt-1.5 block"><input autoComplete="current-password" required type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} className="input-field pr-11" placeholder="Enter your password" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-500 hover:bg-slate-100">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></span>
            </label>
            {securityConfig?.captchaEnabled && (
              <CaptchaWidget resetKey={captchaResetKey} onToken={setCaptchaToken} scope="platform" />
            )}
            <button type="submit" disabled={isSubmitting || securityLoading} className="btn-primary w-full gap-2"><LockKeyhole className="h-4 w-4" />{isSubmitting ? 'Signing in…' : 'Continue'}<ArrowRight className="h-4 w-4" /></button>
          </form>
          <p className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-500">Need the platform dashboard? <Link href="/admin-login" className="font-semibold text-teal-800 hover:text-teal-950">Platform admin sign-in</Link></p>
        </div>
      </section>
    </main>
  );
}