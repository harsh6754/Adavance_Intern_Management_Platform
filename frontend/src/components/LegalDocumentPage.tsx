'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/date-format';

interface LegalDocument {
  section_name: string;
  content_value: {
    title?: string;
    body?: string;
  };
  updated_at: string;
}

function renderDocumentBody(body: string) {
  const blocks = body
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .filter(Boolean)
    .filter((block, index) => !(index === 0 && block.startsWith('# ')));

  return blocks.map((block, index) => {
    if (block.startsWith('### ')) {
      return <h3 key={index} className="mt-7 text-lg font-semibold text-slate-900">{block.slice(4)}</h3>;
    }
    if (block.startsWith('## ')) {
      return <h2 key={index} className="mt-9 text-xl font-semibold text-slate-900">{block.slice(3)}</h2>;
    }
    if (block.startsWith('# ')) {
      return <h2 key={index} className="mt-9 text-xl font-semibold text-slate-900">{block.slice(2)}</h2>;
    }

    const lines = block.split('\n');
    if (lines.every(line => /^-\s/.test(line))) {
      return (
        <ul key={index} className="mt-4 list-disc space-y-2 pl-6">
          {lines.map((line, lineIndex) => <li key={lineIndex}>{line.slice(2)}</li>)}
        </ul>
      );
    }
    if (lines.every(line => /^\d+\.\s/.test(line))) {
      return (
        <ol key={index} className="mt-4 list-decimal space-y-2 pl-6">
          {lines.map((line, lineIndex) => <li key={lineIndex}>{line.replace(/^\d+\.\s/, '')}</li>)}
        </ol>
      );
    }

    return <p key={index} className="mt-4">{lines.join(' ')}</p>;
  });
}

export function LegalDocumentPage({
  document,
  fallbackTitle,
}: {
  document: 'privacy-policy' | 'terms';
  fallbackTitle: string;
}) {
  const [legalDocument, setLegalDocument] = useState<LegalDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api<LegalDocument>(`/content/public/legal/${document}`)
      .then(setLegalDocument)
      .catch((requestError: unknown) => {
        setError(requestError instanceof Error ? requestError.message : 'Unable to load this document.');
      })
      .finally(() => setLoading(false));
  }, [document]);

  const title = legalDocument?.content_value?.title || legalDocument?.section_name || fallbackTitle;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12 sm:px-6">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <Link href="/" className="text-sm font-medium text-teal-700 hover:text-teal-900">
          ← Back to home
        </Link>
        <h1 className="mt-8 text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {loading ? (
          <p className="mt-6 text-sm text-slate-500">Loading document…</p>
        ) : error ? (
          <p role="status" className="mt-6 rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-600">
            {error.includes('not been published')
              ? 'This document has not been published yet. Please check back later.'
              : error}
          </p>
        ) : (
          <>
            <div className="mt-8 text-sm leading-7 text-slate-700">
              {renderDocumentBody(
                (legalDocument?.content_value?.body ?? '')
                  .replace(/^Effective Date:.*$/m, `Effective Date: ${formatDate(legalDocument?.updated_at)}`)
                  .replace(/^Last Updated:.*$/m, `Last Updated: ${formatDate(legalDocument?.updated_at)}`)
              )}
            </div>
          </>
        )}
      </article>
    </main>
  );
}
