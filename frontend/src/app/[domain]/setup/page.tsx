'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';

export default function SetupPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { token, login, user, company } = useAuth();
  const [departments, setDepartments] = useState([{ name: 'Engineering', description: '' }]);
  const [branding, setBranding] = useState({ primaryColor: '#2563eb', secondaryColor: '#1e40af', accentColor: '#3b82f6' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('auth');
    if (!token && stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed?.token && parsed?.user && parsed?.company) {
          login(parsed.token, parsed.user, parsed.company);
        }
      } catch {
        // ignore malformed auth entry
      }
    }
    if (!token && !stored) router.push('/login');
  }, [token, router, login]);

  const addDept = () => setDepartments([...departments, { name: '', description: '' }]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const stored = localStorage.getItem('auth');
    const parsedStored = stored ? JSON.parse(stored) : {};
    const authToken = token || parsedStored.token;
    if (!authToken) {
      setError('You need to be signed in to complete setup.');
      router.push('/login');
      return;
    }
    try {
      await api(`/company/${params.domain}/setup`, {
        method: 'POST',
        body: { departments: departments.filter((d) => d.name), branding },
        token: authToken,
      });
      router.push(`/${params.domain}/dashboard`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed. Please login first.');
      router.push('/login');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-3xl font-bold mb-2">Organization Setup</h1>
        <p className="text-gray-600 mb-8">Configure departments and branding to activate your portal</p>

        <form onSubmit={handleSubmit} className="card space-y-6">
          {error && <div className="bg-red-50 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}

          <div>
            <h3 className="font-semibold mb-3">Departments</h3>
            {departments.map((dept, i) => (
              <div key={i} className="grid grid-cols-2 gap-3 mb-3">
                <input
                  className="input-field"
                  placeholder="Department name"
                  value={dept.name}
                  onChange={(e) => {
                    const updated = [...departments];
                    updated[i].name = e.target.value;
                    setDepartments(updated);
                  }}
                />
                <input
                  className="input-field"
                  placeholder="Description"
                  value={dept.description}
                  onChange={(e) => {
                    const updated = [...departments];
                    updated[i].description = e.target.value;
                    setDepartments(updated);
                  }}
                />
              </div>
            ))}
            <button type="button" onClick={addDept} className="text-sm text-brand-600 font-medium">+ Add Department</button>
          </div>

          <div>
            <h3 className="font-semibold mb-3">Branding</h3>
            <div className="grid grid-cols-3 gap-4">
              {(['primaryColor', 'secondaryColor', 'accentColor'] as const).map((key) => (
                <div key={key}>
                  <label className="block text-xs text-gray-500 mb-1 capitalize">{key.replace('Color', ' Color')}</label>
                  <input
                    type="color"
                    className="w-full h-10 rounded cursor-pointer"
                    value={branding[key]}
                    onChange={(e) => setBranding({ ...branding, [key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Activating Portal...' : 'Activate Portal'}
          </button>
        </form>
      </div>
    </div>
  );
}
