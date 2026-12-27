'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';

interface CaptchaChallenge {
  id: string;
  imageSvg: string;
}

interface CaptchaWidgetProps {
  resetKey: number;
  onToken: (token: string) => void;
  scope?: 'company' | 'platform';
  loginId?: string;
}

export function CaptchaWidget({ resetKey, onToken, scope = 'company', loginId }: CaptchaWidgetProps) {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadChallenge = useCallback(
    () => scope === 'platform'
      ? api<CaptchaChallenge>('/auth/captcha-challenge?scope=platform')
      : api<CaptchaChallenge>('/auth/captcha-challenge', {
        method: 'POST',
        body: { loginId },
      }),
    [scope, loginId]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setChallenge(null);
    setAnswer('');
    setError('');
    onToken('');

    loadChallenge()
      .then((result) => {
        if (!cancelled) setChallenge(result);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Unable to load CAPTCHA challenge.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [resetKey, onToken, loadChallenge]);

  const updateAnswer = (value: string) => {
    const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setAnswer(normalized);
    onToken(challenge && normalized.length === 6 ? `${challenge.id}:${normalized}` : '');
  };

  return (
    <div className="my-3 space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">Enter the characters shown</p>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
          onClick={() => {
            setAnswer('');
            onToken('');
            setChallenge(null);
            setError('');
            setLoading(true);
            loadChallenge()
              .then(setChallenge)
              .catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Unable to load CAPTCHA challenge.'))
              .finally(() => setLoading(false));
          }}
          disabled={loading}
          aria-label="Get a new CAPTCHA challenge"
        >
          <RefreshCw size={13} /> New challenge
        </button>
      </div>
      {challenge && (
        <img
          src={`data:image/svg+xml,${encodeURIComponent(challenge.imageSvg)}`}
          alt="CAPTCHA characters"
          width={220}
          height={64}
          className="h-16 w-[220px] max-w-full rounded"
        />
      )}
      {loading && <p className="text-xs text-slate-500">Loading challenge…</p>}
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      <label className="block text-xs font-medium text-slate-600">
        CAPTCHA answer
        <input
          type="text"
          value={answer}
          onChange={(event) => updateAnswer(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={6}
          disabled={!challenge || loading}
          aria-label="Enter the six CAPTCHA characters"
          className="input-field mt-1 uppercase tracking-[0.2em]"
        />
      </label>
    </div>
  );
}
