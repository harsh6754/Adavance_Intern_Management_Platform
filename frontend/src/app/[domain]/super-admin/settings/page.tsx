'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface PlatformSettings {
  branding: {
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
  };
  policies: Record<string, unknown>;
}

export default function PlatformSettingsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [settings, setSettings] = useState<PlatformSettings>({ branding: {}, policies: {} });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [policyJson, setPolicyJson] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setSettings({ branding: {}, policies: {} });
      setPolicyJson('');
      setError('');
      setMessage('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadSettings = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiClient.get<PlatformSettings>('/platform/settings');
        if (isMounted) {
          setSettings(data);
          setPolicyJson(JSON.stringify(data.policies || {}, null, 2));
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load platform settings');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadSettings();

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const parsedPolicies = policyJson ? JSON.parse(policyJson) : {};
      const updated = await apiClient.patch<PlatformSettings>('/platform/settings', {
        branding: settings.branding,
        policies: parsedPolicies,
      });
      setSettings(updated);
      setPolicyJson(JSON.stringify(updated.policies || {}, null, 2));
      setMessage('Platform settings saved successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save platform settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Platform Settings</h1>
          <p className="text-sm text-slate-500">Configure global policies, platform branding defaults, and onboarding behavior.</p>
        </div>

        {message ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div> : null}
        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        <div className="grid gap-6 xl:grid-cols-[1fr_1.1fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Branding defaults</h2>
            {loading ? (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-slate-600">Loading branding defaults...</div>
            ) : (
              <div className="mt-5 space-y-4">
                <label className="block text-sm text-slate-600">
                  <span className="mb-1 block font-medium text-slate-700">Primary color</span>
                  <input
                    value={settings.branding.primaryColor || ''}
                    onChange={(event) => setSettings((prev) => ({ ...prev, branding: { ...prev.branding, primaryColor: event.target.value } }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                    placeholder="#2563eb"
                  />
                </label>
                <label className="block text-sm text-slate-600">
                  <span className="mb-1 block font-medium text-slate-700">Secondary color</span>
                  <input
                    value={settings.branding.secondaryColor || ''}
                    onChange={(event) => setSettings((prev) => ({ ...prev, branding: { ...prev.branding, secondaryColor: event.target.value } }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                    placeholder="#f59e0b"
                  />
                </label>
                <label className="block text-sm text-slate-600">
                  <span className="mb-1 block font-medium text-slate-700">Accent color</span>
                  <input
                    value={settings.branding.accentColor || ''}
                    onChange={(event) => setSettings((prev) => ({ ...prev, branding: { ...prev.branding, accentColor: event.target.value } }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                    placeholder="#14b8a6"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Policy rules</h2>
            {loading ? (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-slate-600">Loading policies...</div>
            ) : (
              <label className="mt-5 block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Policy JSON</span>
                <textarea
                  value={policyJson}
                  onChange={(event) => setPolicyJson(event.target.value)}
                  className="min-h-[280px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm"
                />
              </label>
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save platform settings'}
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
