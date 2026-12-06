'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { hasPermission } from '@/lib/permissions';
import { showMessage } from '@/lib/swal';

export default function SettingsPage({ params }: { params: { domain: string } }) {
  const { company, user } = useAuth();
  const apiClient = useApi();
  const canManageBranding = ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(user?.role.toUpperCase() || '')
    || hasPermission(user, 'MANAGE_COMPANY_SETTINGS');
  const [branding, setBranding] = useState({
    primaryColor: company?.branding?.primaryColor || '#2563eb',
    secondaryColor: company?.branding?.secondaryColor || '#1e40af',
    accentColor: company?.branding?.accentColor || '#3b82f6',
    logoUrl: company?.logo_url || '',
  });
  const [saved, setSaved] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [securitySettings, setSecuritySettings] = useState<{
    firstLoginPasswordChangeEnabled: boolean;
    captchaEnabled: boolean;
    canManageFirstLoginPasswordChange: boolean;
    canManageCaptcha: boolean;
  } | null>(null);
  const [securityMessage, setSecurityMessage] = useState('');

  useEffect(() => {
    apiClient.get<typeof securitySettings>(`/company/${params.domain}/security-settings`)
      .then((settings) => setSecuritySettings(settings))
      .catch(() => setSecuritySettings(null));
  }, [apiClient, params.domain]);

  const handleSave = async () => {
    try {
      await apiClient.patch(`/company/${params.domain}/branding`, branding);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Failed to save');
    }
  };

  const handlePasswordUpdate = async () => {
    setPasswordMessage('');
    setPasswordLoading(true);
    try {
      await apiClient.patch('/password/profile', {
        currentPassword,
        newPassword,
      });
      setPasswordMessage('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setPasswordMessage(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };

  const updateSecuritySetting = async (field: 'firstLoginPasswordChangeEnabled' | 'captchaEnabled', value: boolean) => {
    setSecurityMessage('');
    try {
      await apiClient.patch(`/company/${params.domain}/security-settings`, { [field]: value });
      setSecuritySettings((current) => current ? { ...current, [field]: value } : current);
      setSecurityMessage('Security setting updated.');
    } catch (err) {
      setSecurityMessage(err instanceof Error ? err.message : 'Unable to update security setting.');
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <h2 className="text-2xl font-bold mb-6">Company Settings & Branding</h2>

      {canManageBranding && (
        <div className="card max-w-xl space-y-6">
          <div>
            <label className="block text-sm font-medium mb-1">Logo URL</label>
            <input className="input-field" value={branding.logoUrl} onChange={(e) => setBranding({ ...branding, logoUrl: e.target.value })} />
          </div>

          <div className="grid grid-cols-3 gap-4">
            {(['primaryColor', 'secondaryColor', 'accentColor'] as const).map((key) => (
              <div key={key}>
                <label className="block text-xs text-gray-500 mb-1 capitalize">{key.replace('Color', '')}</label>
                <input type="color" className="w-full h-10 rounded" value={branding[key]} onChange={(e) => setBranding({ ...branding, [key]: e.target.value })} />
              </div>
            ))}
          </div>

          <button onClick={handleSave} className="btn-primary">{saved ? 'Saved!' : 'Save Branding'}</button>
        </div>
      )}

      {securitySettings && (securitySettings.canManageFirstLoginPasswordChange || securitySettings.canManageCaptcha) && (
        <section className="card mt-6 max-w-xl space-y-4 p-6">
          <h3 className="text-lg font-semibold">Login Security</h3>
          {securityMessage && <p role="status" className="text-sm text-slate-600">{securityMessage}</p>}
          {securitySettings.canManageFirstLoginPasswordChange && (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={securitySettings.firstLoginPasswordChangeEnabled} onChange={(event) => void updateSecuritySetting('firstLoginPasswordChangeEnabled', event.target.checked)} />
              <span>Require new employees and interns to change generated passwords on first login</span>
            </label>
          )}
          {securitySettings.canManageCaptcha && (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={securitySettings.captchaEnabled} onChange={(event) => void updateSecuritySetting('captchaEnabled', event.target.checked)} />
              <span>Require CAPTCHA verification at this company&apos;s login</span>
            </label>
          )}
        </section>
      )}

      <div className="card max-w-xl space-y-6">
        <h3 className="text-lg font-semibold">Update Password</h3>
        {passwordMessage && <p className="text-sm text-gray-700">{passwordMessage}</p>}

        <div>
          <label className="block text-sm font-medium mb-1">Current Password</label>
          <input type="password" className="w-full border rounded px-3 py-2" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">New Password</label>
          <input type="password" className="w-full border rounded px-3 py-2" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </div>

        <button onClick={handlePasswordUpdate} disabled={passwordLoading} className="btn-primary">
          {passwordLoading ? 'Updating...' : 'Update Password'}
        </button>
      </div>
    </DashboardLayout>
  );
}
