'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Building2 } from 'lucide-react';

export default function ForgotPasswordPage() {
  const [companyDomain, setCompanyDomain] = useState('');
  const [loginId, setLoginId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);

    try {
      const data = await api<{ temporaryPassword: string }>('/password/forgot', {
        method: 'POST',
        body: { companyDomain, loginId },
      });
      setMessage(`Password reset. Use temporary password: ${data.temporaryPassword}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 to-white p-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Building2 className="w-12 h-12 text-brand-600 mx-auto mb-3" />
          <h1 className="text-2xl font-bold">Forgot Password</h1>
          <p className="text-gray-600 mt-1">Reset your password using your company domain and login ID.</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-5">
          {error && <div className="bg-red-50 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}
          {message && <div className="bg-green-50 text-green-700 px-4 py-3 rounded-lg text-sm">{message}</div>}

          <div>
            <label className="block text-sm font-medium mb-1.5">Company Domain</label>
            <input type="text" className="input-field" value={companyDomain} onChange={(e) => setCompanyDomain(e.target.value)} placeholder="examplecompany" required />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">Intern ID / Email / Employee ID</label>
            <input type="text" className="input-field" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="CASEPOINT-INT-000001 or email" required />
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Resetting...' : 'Reset Password'}
          </button>
        </form>

        <p className="text-center mt-6 text-sm text-gray-600">
          Back to{' '}
          <Link href="/login" className="text-brand-600 font-medium hover:underline">
            Login
          </Link>
        </p>
      </div>
    </div>
  );
}
