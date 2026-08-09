'use client';

import { useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SACard, SAAlert,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { User, Shield, Lock, Eye, EyeOff, Save, CheckCircle2 } from 'lucide-react';

export default function PlatformProfilePage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();
  const api = useApi();
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const handlePasswordChange = async () => {
    setMsg(''); setError('');
    if (!pwForm.currentPassword || !pwForm.newPassword) { setError('All password fields are required.'); return; }
    if (pwForm.newPassword.length < 8) { setError('New password must be at least 8 characters.'); return; }
    if (pwForm.newPassword !== pwForm.confirmPassword) { setError('New passwords do not match.'); return; }
    setSaving(true);
    try {
      await api.patch('/password/profile', { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword });
      setMsg('Password updated successfully.');
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to update password'); }
    finally { setSaving(false); }
  };

  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase() || 'PA';

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<User size={18} />} iconColor="blue"
          title="Admin Profile" subtitle="Manage your platform administrator identity and security settings." />

        {msg && <SAAlert type="success">{msg}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-grid-2">
          {/* Profile card */}
          <SACard title="Profile Details" actions={<Shield size={16} style={{ color: '#94a3b8' }} />}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* avatar */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.1rem' }}>
                <div style={{
                  width: '4.5rem', height: '4.5rem', borderRadius: '50%',
                  background: 'linear-gradient(135deg,#2563eb,#1e40af)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#fff', fontSize: '1.4rem', fontWeight: 700,
                  boxShadow: '0 6px 20px rgba(37,99,235,0.3)', flexShrink: 0,
                }}>
                  {initials}
                </div>
                <div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: '1.05rem', color: '#0f172a' }}>
                    {user?.firstName} {user?.lastName}
                  </p>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>{user?.email}</p>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.4rem',
                    padding: '0.15rem 0.6rem', borderRadius: 9999, fontSize: '0.68rem', fontWeight: 600,
                    background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe',
                    textTransform: 'uppercase', letterSpacing: '0.05em',
                  }}>
                    <Shield size={10} /> Platform Admin
                  </span>
                </div>
              </div>

              {/* details grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', marginTop: '0.25rem' }}>
                {[
                  { label: 'First Name',  value: user?.firstName ?? '—' },
                  { label: 'Last Name',   value: user?.lastName ?? '—'  },
                  { label: 'Email',       value: user?.email ?? '—', span: true },
                  { label: 'Role',        value: user?.role ?? '—'      },
                  { label: 'Employee ID', value: user?.employeeId ?? '—'},
                ].map(field => (
                  <div key={field.label}
                    style={{ gridColumn: field.span ? 'span 2' : 'span 1',
                      padding: '0.75rem', background: '#f8fafc',
                      border: '1px solid #e2e8f0', borderRadius: '0.55rem' }}>
                    <p style={{ margin: '0 0 0.2rem', fontSize: '0.68rem', fontWeight: 600,
                      textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94a3b8' }}>
                      {field.label}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 600, color: '#0f172a', wordBreak: 'break-all' }}>
                      {field.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* 2FA notice */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.75rem 1rem',
                background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.55rem' }}>
                <CheckCircle2 size={16} style={{ color: '#16a34a', flexShrink: 0 }} />
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#15803d' }}>
                  Two-factor authentication is enabled at the platform level for your account.
                </p>
              </div>
            </div>
          </SACard>

          {/* Security card */}
          <SACard title="Change Password" actions={<Lock size={16} style={{ color: '#94a3b8' }} />}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {[
                { key: 'currentPassword', label: 'Current Password', show: showCurrent, toggle: () => setShowCurrent(v => !v) },
                { key: 'newPassword',     label: 'New Password (min 8 chars)', show: showNew, toggle: () => setShowNew(v => !v) },
              ].map(({ key, label, show, toggle }) => (
                <div key={key} className="sa-field">
                  <label className="sa-label">{label}</label>
                  <div style={{ position: 'relative' }}>
                    <input className="sa-input" type={show ? 'text' : 'password'}
                      style={{ paddingRight: '2.5rem' }}
                      value={pwForm[key as keyof typeof pwForm]}
                      onChange={e => setPwForm(p => ({ ...p, [key]: e.target.value }))} />
                    <button type="button" onClick={toggle}
                      style={{ position: 'absolute', right: '0.7rem', top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}>
                      {show ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              ))}

              <div className="sa-field">
                <label className="sa-label">Confirm New Password</label>
                <input className="sa-input" type="password"
                  value={pwForm.confirmPassword}
                  onChange={e => setPwForm(p => ({ ...p, confirmPassword: e.target.value }))} />
                {pwForm.newPassword && pwForm.confirmPassword && pwForm.newPassword !== pwForm.confirmPassword && (
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.73rem', color: '#ef4444' }}>Passwords do not match</p>
                )}
              </div>

              <button className="sa-btn primary lg" disabled={saving} onClick={handlePasswordChange}
                style={{ marginTop: '0.25rem' }}>
                <Save size={14} /> {saving ? 'Updating…' : 'Update Password'}
              </button>
            </div>
          </SACard>
        </div>
      </SAPage>
    </DashboardLayout>
  );
}
