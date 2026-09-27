'use client';

import { DashboardLayout } from '@/components/DashboardLayout';
import PlatformEmailTemplates from '@/components/PlatformEmailTemplates';
import { useAuth } from '@/lib/auth-context';

export default function PlatformEmailTemplatesPage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();

  return (
    <DashboardLayout domain={params.domain}>
      {user?.role === 'PLATFORM_ADMIN'
        ? <PlatformEmailTemplates />
        : <div className="card p-6">Platform Admin access required.</div>}
    </DashboardLayout>
  );
}