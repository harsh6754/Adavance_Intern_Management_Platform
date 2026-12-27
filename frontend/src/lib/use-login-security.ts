'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

interface LoginSecurityConfig {
  captchaEnabled: boolean;
}

export function useLoginSecurity(scope: 'company' | 'platform', loginId?: string) {
  const [config, setConfig] = useState<LoginSecurityConfig | null>(null);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (scope === 'company' && !loginId) {
      setConfig({ captchaEnabled: false });
      setLoading(false);
      return () => { cancelled = true; };
    }

    setConfig(null);
    setLoading(true);
    const request = scope === 'platform'
      ? api<LoginSecurityConfig>('/auth/security-config?scope=platform')
      : api<LoginSecurityConfig>('/auth/login-security', {
        method: 'POST',
        body: { loginId },
      });
    request
      .then((result) => { if (!cancelled) setConfig(result); })
      .catch(() => {
        if (!cancelled) setConfig({ captchaEnabled: true });
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [scope, loginId]);

  const resetCaptcha = () => {
    setCaptchaToken('');
    setCaptchaResetKey((current) => current + 1);
  };

  return { config, captchaToken, setCaptchaToken, captchaResetKey, resetCaptcha, loading };
}