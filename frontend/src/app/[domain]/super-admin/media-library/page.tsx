'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface MediaItem {
  id: string;
  name: string;
  alt_text: string | null;
  file_url: string;
  mime_type: string | null;
  section_key: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export default function MediaLibraryPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', fileUrl: '', mimeType: '', sectionKey: '', status: 'PUBLISHED' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setItems([]);
      setError('');
      setMessage('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadMedia = async () => {
      setLoading(true);
      setError('');
      try {
        const media = await apiClient.get<MediaItem[]>('/content/admin/media');
        if (isMounted) {
          setItems(media || []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load media library');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadMedia();

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const created = await apiClient.post<MediaItem>('/content/admin/media', {
        name: form.name,
        fileUrl: form.fileUrl,
        mimeType: form.mimeType || undefined,
        sectionKey: form.sectionKey || undefined,
        status: form.status,
      });
      setItems((current) => [created, ...current]);
      setMessage('Media asset added.');
      setForm({ name: '', fileUrl: '', mimeType: '', sectionKey: '', status: 'PUBLISHED' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload media');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Media Library</h1>
          <p className="text-sm text-slate-500">Manage platform media assets and published visual content.</p>
        </div>

        {message ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div> : null}
        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        <div className="grid gap-6 xl:grid-cols-[1fr_1.2fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Add media asset</h2>
            <div className="mt-5 space-y-4">
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Name</span>
                <input
                  value={form.name}
                  onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">File URL</span>
                <input
                  value={form.fileUrl}
                  onChange={(event) => setForm((prev) => ({ ...prev, fileUrl: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">MIME type</span>
                <input
                  value={form.mimeType}
                  onChange={(event) => setForm((prev) => ({ ...prev, mimeType: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                  placeholder="image/png"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Section key</span>
                <input
                  value={form.sectionKey}
                  onChange={(event) => setForm((prev) => ({ ...prev, sectionKey: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                  placeholder="hero, features_intro"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Status</span>
                <select
                  value={form.status}
                  onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </label>
              <button
                onClick={handleSave}
                disabled={saving || !form.name || !form.fileUrl}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Add media'}
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Library</h2>
            {loading ? (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-slate-600">Loading media assets...</div>
            ) : (
              <div className="mt-5 space-y-3">
                {items.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">No media assets have been uploaded yet.</div>
                ) : (
                  <div className="space-y-3">
                    {items.map((item) => (
                      <div key={item.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900">{item.name}</p>
                            <p className="text-sm text-slate-500">{item.mime_type || 'unknown type'}</p>
                          </div>
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">{item.status}</span>
                        </div>
                        <p className="mt-3 text-sm text-slate-600">{item.section_key || 'Unassigned section'}</p>
                        <a href={item.file_url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium text-slate-900 underline">View asset</a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
