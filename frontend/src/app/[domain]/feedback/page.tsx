'use client';

import { DashboardLayout } from '@/components/DashboardLayout';
import FeedbackManagement from '@/components/FeedbackManagement';
import { useAuth } from '@/lib/auth-context';
import { hasPermission } from '@/lib/permissions';
import { MessageSquareText } from 'lucide-react';

export default function CompanyFeedbackPage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();
  const canManage = user?.role === 'SUPER_ADMIN'
    || user?.role === 'PRIMARY_ADMIN'
    || hasPermission(user, 'CREATE_FEEDBACK_FORM')
    || hasPermission(user, 'VIEW_FEEDBACK_RESPONSES');
  const canCreate = user?.role === 'SUPER_ADMIN'
    || user?.role === 'PRIMARY_ADMIN'
    || hasPermission(user, 'CREATE_FEEDBACK_FORM');

  return <DashboardLayout domain={params.domain}>
    {canManage ? <FeedbackManagement platformMode={false} domain={params.domain} canCreate={canCreate} /> : (
      <div className="mx-auto max-w-2xl py-12 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><MessageSquareText className="h-6 w-6" /></span><h2 className="mt-4 text-xl font-semibold text-slate-950">Feedback</h2><p className="mt-2 text-sm leading-6 text-slate-500">Feedback forms assigned to you appear automatically in the app. After you submit a response, the form is removed from your pending list.</p></div>
    )}
  </DashboardLayout>;
}