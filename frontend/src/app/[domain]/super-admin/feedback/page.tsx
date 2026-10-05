'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/components/DashboardLayout';
import FeedbackManagement from '@/components/FeedbackManagement';
import { useAuth } from '@/lib/auth-context';

export default function PlatformFeedbackPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && user?.role !== 'PLATFORM_ADMIN') router.replace(`/${params.domain}/dashboard`);
  }, [isLoading, params.domain, router, user?.role]);

  return <DashboardLayout domain={params.domain}>
    {user?.role === 'PLATFORM_ADMIN' && <FeedbackManagement platformMode domain={params.domain} />}
  </DashboardLayout>;
}