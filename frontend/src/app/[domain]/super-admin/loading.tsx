import AppIcon from '@/components/AppIcon';

export default function Loading() {
  return (
    <div className="p-6 flex items-center justify-center" style={{ minHeight: 120 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <AppIcon size={64} />
        <div className="text-sm text-slate-500">Loading the super-admin console…</div>
      </div>
    </div>
  );
}
