'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Building2, Clock3 } from 'lucide-react';

export default function RegisterPage() {
  const [form, setForm] = useState({
    name: '',
    domain: '',
    companyType: 'Enterprise',
    email: '',
    password: '',
    hrName: '',
    hrEmail: '',
    hrPhone: '',
    adminFirstName: '',
    adminLastName: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<{ message: string; domain: string } | null>(null);

  const update = (field: string, value: string) => setForm((f) => ({ ...f, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api<{ message: string; requiresApproval: boolean; company: { domain: string; portalUrl?: string } }>('/company/register', {
        method: 'POST',
        body: form,
      });
      setSuccess({
        message: 'Your registration request has been submitted for platform admin review.',
        domain: form.domain,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,_#eff6ff,_#f8fafc_55%,_#eef2ff_100%)] px-4 py-8 sm:px-6">
        <div className="card max-w-lg text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
            <Clock3 className="h-7 w-7" />
          </div>
          <h2 className="mb-2 text-2xl font-bold text-slate-900">Registration Submitted</h2>
          <p className="mb-6 text-slate-600">
            {success.message} Once the platform admin approves your request, you will be able to sign in and complete the portal setup.
          </p>
          <Link href="/login" className="btn-primary inline-flex">
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#eff6ff,_#f8fafc_55%,_#eef2ff_100%)] px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 shadow-sm">
            <Building2 className="h-7 w-7" />
          </div>
          <h1 className="text-3xl font-bold text-slate-900">Register Your Company</h1>
          <p className="mt-2 text-slate-600">Company-first registration — onboard employees and interns after setup</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-6">
          {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Name *</label>
              <input className="input-field" value={form.name} onChange={(e) => update('name', e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Portal Domain *</label>
              <input className="input-field" placeholder="casepoint" value={form.domain} onChange={(e) => update('domain', e.target.value)} required />
              <p className="mt-1 text-xs text-slate-500">portal.com/{form.domain || 'your-domain'}</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Type</label>
              <select className="input-field" value={form.companyType} onChange={(e) => update('companyType', e.target.value)}>
                <option>Enterprise</option>
                <option>Startup</option>
                <option>University</option>
                <option>Government</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Email *</label>
              <input type="email" className="input-field" value={form.email} onChange={(e) => update('email', e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin Password *</label>
              <input type="password" className="input-field" value={form.password} onChange={(e) => update('password', e.target.value)} minLength={8} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin First Name *</label>
              <input className="input-field" value={form.adminFirstName} onChange={(e) => update('adminFirstName', e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin Last Name *</label>
              <input className="input-field" value={form.adminLastName} onChange={(e) => update('adminLastName', e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">HR Name</label>
              <input className="input-field" value={form.hrName} onChange={(e) => update('hrName', e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">HR Email</label>
              <input type="email" className="input-field" value={form.hrEmail} onChange={(e) => update('hrEmail', e.target.value)} />
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Registering...' : 'Register Company'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered? <Link href="/login" className="font-medium text-blue-600 hover:underline">Login</Link>
        </p>
      </div>
    </div>
  );
}
