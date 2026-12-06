'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LockKeyhole } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

export default function FirstLoginPasswordPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, company, token, login, isLoading } = useAuth();
  const apiClient = useApi();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isLoading && (!token || !user)) router.replace('/login');
    else if (!isLoading && user && !user.mustChangePassword) router.replace(`/${params.domain}/dashboard`);
  }, [isLoading, token, user, params.domain, router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const result = await apiClient.patch<{ token: string }>('/password/profile', { newPassword: password });
      if (!user || !company) throw new Error('Your session could not be restored. Sign in again.');
      login(result.token, { ...user, mustChangePassword: false }, company);
      router.replace(user.role === 'PLATFORM_ADMIN'
        ? `/${company.domain}/super-admin`
        : `/${company.domain}/dashboard`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to update password.');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || !user?.mustChangePassword) return null;

  return (
    <DashboardLayout domain={params.domain}>
      <main className="mx-auto mt-10 max-w-lg">
        <form onSubmit={submit} className="card space-y-5 p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-amber-100 text-amber-900"><LockKeyhole size={19} /></span>
            <div>
              <h1 className="text-xl font-semibold">Set a new password</h1>
              <p className="text-sm text-slate-600">Your temporary password must be changed before you continue.</p>
            </div>
          </div>
          {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <label className="block text-sm font-medium">New password
            <input autoComplete="new-password" type="password" minLength={8} required className="input-field mt-1" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="block text-sm font-medium">Confirm new password
            <input autoComplete="new-password" type="password" minLength={8} required className="input-field mt-1" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </label>
          <button type="submit" className="btn-primary w-full" disabled={saving}>{saving ? 'Updating password…' : 'Update password and continue'}</button>
        </form>
      </main>
    </DashboardLayout>
  );
}