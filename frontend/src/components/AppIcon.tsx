export default function AppIcon({ size = 72 }: { size?: number }) {
  const s = size;
  return (
    <svg width={s} height={s} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <rect x="2" y="2" width="60" height="60" rx="12" fill="#0ea5a4" />
      <g transform="translate(8,8)">
        <rect x="0" y="0" width="48" height="48" rx="10" fill="#ffffff" opacity="0.06" />
        <path d="M6 30 L18 16 L30 30 L42 12" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.95" />
        <circle cx="36" cy="36" r="6" fill="#ffffff" opacity="0.9" />
      </g>
    </svg>
  );
}
