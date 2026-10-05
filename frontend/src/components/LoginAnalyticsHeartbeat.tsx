'use client';

import { useEffect } from 'react';
import { useApi, useAuth } from '@/lib/auth-context';

export default function LoginAnalyticsHeartbeat() {
  const { user, isLoading } = useAuth();
  const api = useApi();

  useEffect(() => {
    if (isLoading || !user) return;
    const sendHeartbeat = () => { void api.post('/analytics/heartbeat', {}).catch(() => {}); };
    sendHeartbeat();
    const intervalId = window.setInterval(sendHeartbeat, 30000);
    const onVisibility = () => { if (document.visibilityState === 'visible') sendHeartbeat(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, isLoading, user]);

  return null;
}