'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/lib/auth-context';
import { ToastProvider } from '@/components/Toast';
import MaintenanceNotice from '@/components/MaintenanceNotice';
import FeedbackPrompt from '@/components/FeedbackPrompt';
import LoginAnalyticsHeartbeat from '@/components/LoginAnalyticsHeartbeat';
import { useState } from 'react';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          {children}
          <MaintenanceNotice />
          <FeedbackPrompt />
          <LoginAnalyticsHeartbeat />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
