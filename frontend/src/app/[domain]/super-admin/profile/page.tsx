'use client';

import { useEffect } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth } from '@/lib/auth-context';

export default function PlatformProfilePage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      // intentionally no redirect here; DashboardLayout handles authentication and domain validation
    }
  }, [user?.role]);

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Admin Profile</h1>
          <p className="text-sm text-slate-500">Manage your platform admin profile and credentials.</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Profile details</h2>
            <div className="mt-5 space-y-4 text-sm text-slate-700">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Name</p>
                <p className="mt-1 font-medium text-slate-900">{user?.firstName} {user?.lastName}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Email</p>
                <p className="mt-1 font-medium text-slate-900">{user?.email || 'Not available'}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Role</p>
                <p className="mt-1 font-medium text-slate-900">{user?.role}</p>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Security</h2>
            <div className="mt-5 space-y-4 text-sm text-slate-700">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Password</p>
                <button className="mt-3 rounded-2xl bg-slate-900 px-4 py-2 text-sm font-medium text-white">Change password</button>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Two-factor authentication</p>
                <p className="mt-1 text-slate-600">Enabled at the platform level for secure admin access.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
