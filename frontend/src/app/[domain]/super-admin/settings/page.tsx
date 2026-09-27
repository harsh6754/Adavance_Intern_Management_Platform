'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SACard, SAAlert, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Settings, Palette, FileCode, Save, RotateCcw } from 'lucide-react';

interface PlatformSettings {
  branding: { primaryColor?: string; secondaryColor?: string; accentColor?: string };
  policies: Record<string, unknown>;
}

export default function PlatformSettingsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [settings, setSettings] = useState<PlatformSettings>({ branding: {}, policies: {} });
  const [policyJson, setPolicyJson] = useState('{}');
  const [jsonError, setJsonError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<PlatformSettings>('/platform/settings')
      .then(d => { setSettings(d); setPolicyJson(JSON.stringify(d.policies ?? {}, null, 2)); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const handleJsonChange = (val: string) => {
    setPolicyJson(val);
    try { JSON.parse(val); setJsonError(''); }
    catch { setJsonError('Invalid JSON — fix before saving.'); }
  };

  const handleSave = async () => {
    if (jsonError) { setError('Fix JSON errors before saving.'); return; }
    setSaving(true); setMsg(''); setError('');
    try {
      const updated = await api.patch<PlatformSettings>('/platform/settings', {
        branding: settings.branding,
        policies: JSON.parse(policyJson),
      });
      setSettings(updated);
      setPolicyJson(JSON.stringify(updated.policies ?? {}, null, 2));
      setMsg('Platform settings saved successfully.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(false); }
  };

  const COLORS: { key: keyof PlatformSettings['branding']; label: string; placeholder: string }[] = [
    { key: 'primaryColor',   label: 'Primary Colour',   placeholder: '#2563eb' },
    { key: 'secondaryColor', label: 'Secondary Colour', placeholder: '#f59e0b' },
    { key: 'accentColor',    label: 'Accent Colour',    placeholder: '#14b8a6' },
  ];

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Settings size={18} />} iconColor="slate"
          title="Platform Settings"
          subtitle="Configure global branding defaults, policy rules, and onboarding behaviour."
          >
          <button className="sa-btn primary lg" disabled={saving || loading} onClick={handleSave}>
            <Save size={14} /> {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </SAPageHeader>

        {msg && <SAAlert type="success">{msg}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        {loading ? <SACard><SASkeleton rows={5} /></SACard> : (
          <div className="sa-grid-2">
            {/* Branding */}
            <SACard title="Branding Defaults" subtitle="Platform-wide colour tokens"
              actions={<Palette size={16} style={{ color: '#94a3b8' }} />}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {COLORS.map(({ key, label, placeholder }) => (
                  <div key={key} className="sa-field">
                    <label className="sa-label">{label}</label>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <input type="color"
                          value={settings.branding[key] || '#2563eb'}
                          onChange={e => setSettings(p => ({ ...p, branding: { ...p.branding, [key]: e.target.value } }))}
                          style={{ width: 38, height: 38, border: '1.5px solid #e2e8f0', borderRadius: '0.45rem',
                            padding: 2, cursor: 'pointer', background: 'none' }} />
                      </div>
                      <input className="sa-input" placeholder={placeholder}
                        value={settings.branding[key] ?? ''}
                        onChange={e => setSettings(p => ({ ...p, branding: { ...p.branding, [key]: e.target.value } }))} />
                    </div>
                    {settings.branding[key] && (
                      <div style={{ height: 4, borderRadius: 9999, marginTop: 4,
                        background: settings.branding[key], border: '1px solid #e2e8f0' }} />
                    )}
                  </div>
                ))}
              </div>
            </SACard>

            {/* Policy JSON */}
            <SACard title="Policy Rules" subtitle="Platform-wide JSON configuration"
              actions={
                <button className="sa-btn ghost sm" onClick={() => {
                  setPolicyJson(JSON.stringify(settings.policies ?? {}, null, 2));
                  setJsonError('');
                }}>
                  <RotateCcw size={12} /> Reset
                </button>
              }>
              <div className="sa-field">
                <label className="sa-label" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FileCode size={13} /> policy.json
                </label>
                <textarea
                  value={policyJson}
                  onChange={e => handleJsonChange(e.target.value)}
                  className="sa-textarea"
                  style={{
                    minHeight: '22rem', fontFamily: "'Courier New', Courier, monospace",
                    fontSize: '0.8rem', lineHeight: 1.6,
                    borderColor: jsonError ? '#fca5a5' : undefined,
                    background: jsonError ? '#fff5f5' : undefined,
                  }} />
                {jsonError && (
                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    {jsonError}
                  </p>
                )}
              </div>
            </SACard>
          </div>
        )}

      </SAPage>
    </DashboardLayout>
  );
}
