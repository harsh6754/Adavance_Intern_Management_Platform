'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SABadge, SAEmpty, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Image, Upload, ExternalLink, FileImage, Plus } from 'lucide-react';

interface MediaItem {
  id: string; name: string; alt_text: string | null; file_url: string;
  mime_type: string | null; section_key: string | null; status: string;
  created_at: string;
}

const EMPTY_FORM = { name: '', fileUrl: '', mimeType: '', sectionKey: '', status: 'PUBLISHED' };

export default function MediaLibraryPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<MediaItem[]>('/content/admin/media')
      .then(d => setItems(d ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const handleAdd = async () => {
    if (!form.name || !form.fileUrl) { setError('Name and File URL are required.'); return; }
    setSaving(true); setMsg(''); setError('');
    try {
      const created = await api.post<MediaItem>('/content/admin/media', {
        name: form.name, fileUrl: form.fileUrl,
        mimeType: form.mimeType || undefined,
        sectionKey: form.sectionKey || undefined,
        status: form.status,
      });
      setItems(prev => [created, ...prev]);
      setMsg('Media asset added to library.');
      setForm(EMPTY_FORM); setShowForm(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setSaving(false); }
  };

  const images = items.filter(i => i.mime_type?.startsWith('image'));
  const published = items.filter(i => i.status === 'PUBLISHED').length;

  const disableMedia = async (id: string) => {
    try {
      await api.patch(`/content/admin/media/${id}/status`, { status: 'DRAFT' });
      setItems(prev => prev.map(item => item.id === id ? { ...item, status: 'DRAFT' } : item));
      setMsg('Media asset disabled.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not disable media'); }
  };

  const deleteMedia = async (id: string) => {
    try {
      await api.delete(`/content/admin/media/${id}`);
      setItems(prev => prev.filter(item => item.id !== id));
      setMsg('Media asset deleted.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete media'); }
  };

  const isImage = (m: MediaItem) => m.mime_type?.startsWith('image') || m.file_url.match(/\.(png|jpg|jpeg|gif|webp|svg)/i);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Image size={18} />} iconColor="cyan"
          title="Media Library" subtitle="Manage platform visual assets, images, and published media."
          >
          <button className="sa-btn primary" onClick={() => setShowForm(v => !v)}>
            <Plus size={14} /> Add Asset
          </button>
        </SAPageHeader>

        {msg && <SAAlert type="success">{msg}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<FileImage size={16} />} iconColor="cyan" value={items.length} label="Total Assets" />
          <SAStatCard icon={<Image size={16} />} iconColor="blue" value={images.length} label="Images" />
          <SAStatCard icon={<Upload size={16} />} iconColor="emerald" value={published} label="Published" />
          <SAStatCard icon={<FileImage size={16} />} iconColor="amber"
            value={items.length - published} label="Drafts" />
        </div>

        {showForm && (
          <SACard title="Add New Asset" subtitle="Provide a URL to add a media asset to the library"
            actions={<button className="sa-btn ghost sm" onClick={() => setShowForm(false)}>Cancel</button>}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
              <div className="sa-field">
                <label className="sa-label">Asset Name *</label>
                <input className="sa-input" placeholder="Hero background" value={form.name}
                  onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="sa-field">
                <label className="sa-label">MIME Type</label>
                <input className="sa-input" placeholder="image/png" value={form.mimeType}
                  onChange={e => setForm(p => ({ ...p, mimeType: e.target.value }))} />
              </div>
              <div className="sa-field" style={{ gridColumn: 'span 2' }}>
                <label className="sa-label">File URL *</label>
                <input className="sa-input" placeholder="https://cdn.example.com/image.png" value={form.fileUrl}
                  onChange={e => setForm(p => ({ ...p, fileUrl: e.target.value }))} />
              </div>
              <div className="sa-field">
                <label className="sa-label">Section Key</label>
                <input className="sa-input" placeholder="hero, features_intro…" value={form.sectionKey}
                  onChange={e => setForm(p => ({ ...p, sectionKey: e.target.value }))} />
              </div>
              <div className="sa-field">
                <label className="sa-label">Status</label>
                <select className="sa-input" value={form.status}
                  onChange={e => setForm(p => ({ ...p, status: e.target.value }))}>
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </div>
            </div>
            <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button className="sa-btn primary" disabled={saving} onClick={handleAdd}>
                <Upload size={14} /> {saving ? 'Adding…' : 'Add to Library'}
              </button>
            </div>
          </SACard>
        )}

        {loading ? (
          <SACard><SASkeleton rows={5} /></SACard>
        ) : items.length === 0 ? (
          <SACard>
            <SAEmpty icon={<Image size={22} />} title="No media assets yet"
              sub={'Click "Add Asset" to upload the first item to your library.'} />
          </SACard>
        ) : (
          <SACard title={`Library (${items.length})`} subtitle="All platform media assets">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1rem' }}>
              {items.map(item => (
                <div key={item.id} style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', overflow: 'hidden',
                  background: '#fff', display: 'flex', flexDirection: 'column' }}>
                  {isImage(item) ? (
                    <div style={{ height: 140, background: '#f1f5f9', overflow: 'hidden' }}>
                      <img src={item.file_url} alt={item.alt_text ?? item.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                    </div>
                  ) : (
                    <div style={{ height: 100, background: '#f1f5f9', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', color: '#94a3b8' }}>
                      <FileImage size={36} />
                    </div>
                  )}
                  <div style={{ padding: '0.75rem', flex: 1, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <p style={{ margin: 0, fontWeight: 600, fontSize: '0.84rem', color: '#0f172a',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</p>
                    <p style={{ margin: 0, fontSize: '0.72rem', color: '#94a3b8' }}>
                      {item.mime_type ?? 'Unknown type'}{item.section_key ? ` · ${item.section_key}` : ''}
                    </p>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '0.4rem' }}>
                      <SABadge status={item.status} />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <a href={item.file_url} target="_blank" rel="noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                            fontSize: '0.75rem', color: '#2563eb', textDecoration: 'none' }}>
                          <ExternalLink size={11} /> View
                        </a>
                        <button className="sa-btn ghost sm" onClick={() => disableMedia(item.id)}>Disable</button>
                        <button className="sa-btn red sm" onClick={() => deleteMedia(item.id)}>Delete</button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </SACard>
        )}
      </SAPage>
    </DashboardLayout>
  );
}
