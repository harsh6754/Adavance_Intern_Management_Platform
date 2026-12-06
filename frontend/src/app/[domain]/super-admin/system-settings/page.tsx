'use client';

import { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SACard, SAAlert, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';

interface SecurityCompany {
  id: string;
  name: string;
  domain: string;
  firstLoginPasswordChangeEnabled: boolean;
  captchaEnabled: boolean;
  allowCompanyPasswordChangeSetting: boolean;
  allowCompanyCaptchaSetting: boolean;
}

interface PlatformSecuritySettings {
  defaults: { firstLoginPasswordChangeEnabled: boolean; captchaEnabled: boolean };
  companies: SecurityCompany[];
}

export default function PlatformSystemSettingsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [security, setSecurity] = useState<PlatformSecuritySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setLoading(false);
      return;
    }
    api.get<PlatformSecuritySettings>('/platform/security-settings')
      .then(setSecurity)
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Unable to load login security settings.'))
      .finally(() => setLoading(false));
  }, [api, token, user?.role]);

  const updateGlobalSecurity = async (
    field: 'firstLoginPasswordChangeEnabled' | 'captchaEnabled',
    value: boolean
  ) => {
    setError('');
    setMessage('');
    try {
      await api.patch('/platform/security-settings', { [field]: value });
      setSecurity((current) => current ? {
        ...current,
        defaults: { ...current.defaults, [field]: value },
        companies: current.companies.map((company) => ({ ...company, [field]: value })),
      } : current);
      setMessage('Security setting applied to every company.');
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update security settings.');
    }
  };

  const updateCompanySecurity = async (companyId: string, field: keyof SecurityCompany, value: boolean) => {
    setError('');
    setMessage('');
    try {
      await api.patch(`/platform/security-settings/companies/${companyId}`, { [field]: value });
      setSecurity((current) => current ? {
        ...current,
        companies: current.companies.map((company) => company.id === companyId ? { ...company, [field]: value } : company),
      } : current);
      setMessage('Company login security setting updated.');
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update company security settings.');
    }
  };

  const securityToggle = (
    label: string,
    checked: boolean,
    onChange: (value: boolean) => void,
    disabled = false,
  ) => (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader
          icon={<Settings size={18} />}
          iconColor="slate"
          title="System Settings"
          subtitle="Manage platform-wide login security defaults, company overrides, and administrator permissions."
        />

        {message && <SAAlert type="success">{message}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        {loading ? (
          <SACard><SASkeleton rows={5} /></SACard>
        ) : security ? (
          <div className="mt-6 space-y-5">
            <SACard title="Global Login Security" subtitle="Apply these defaults to every company, including companies added later">
              <div className="space-y-4">
                {securityToggle(
                  'Require a password change on first login with generated credentials',
                  security.defaults.firstLoginPasswordChangeEnabled,
                  (value) => void updateGlobalSecurity('firstLoginPasswordChangeEnabled', value)
                )}
                {securityToggle(
                  'Require CAPTCHA verification at login',
                  security.defaults.captchaEnabled,
                  (value) => void updateGlobalSecurity('captchaEnabled', value)
                )}
              </div>
            </SACard>

            <SACard title="Company Login Security" subtitle="Override settings for a company and grant its administrators control">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs uppercase text-slate-500">
                      <th className="py-2 pr-4">Company</th>
                      <th className="py-2 pr-4">First login password</th>
                      <th className="py-2 pr-4">CAPTCHA</th>
                      <th className="py-2 pr-4">Allow company admin password control</th>
                      <th className="py-2">Allow company admin CAPTCHA control</th>
                    </tr>
                  </thead>
                  <tbody>
                    {security.companies.map((company) => (
                      <tr key={company.id} className="border-b last:border-0">
                        <td className="py-3 pr-4">
                          <span className="block font-medium text-slate-900">{company.name}</span>
                          <span className="text-xs text-slate-500">{company.domain}</span>
                        </td>
                        <td className="py-3 pr-4">{securityToggle('Enabled', company.firstLoginPasswordChangeEnabled, (value) => void updateCompanySecurity(company.id, 'firstLoginPasswordChangeEnabled', value))}</td>
                        <td className="py-3 pr-4">{securityToggle('Enabled', company.captchaEnabled, (value) => void updateCompanySecurity(company.id, 'captchaEnabled', value))}</td>
                        <td className="py-3 pr-4">{securityToggle('Granted', company.allowCompanyPasswordChangeSetting, (value) => void updateCompanySecurity(company.id, 'allowCompanyPasswordChangeSetting', value))}</td>
                        <td className="py-3">{securityToggle('Granted', company.allowCompanyCaptchaSetting, (value) => void updateCompanySecurity(company.id, 'allowCompanyCaptchaSetting', value))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!security.companies.length && <p className="py-4 text-sm text-slate-500">No company portals are registered.</p>}
              </div>
            </SACard>
          </div>
        ) : null}
      </SAPage>
    </DashboardLayout>
  );
}
