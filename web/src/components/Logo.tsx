export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="vg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#vg)" />
      <path d="M32 16c-9.6 0-17.8 6.3-21.2 15.2a2.4 2.4 0 0 0 0 1.6C14.2 41.7 22.4 48 32 48s17.8-6.3 21.2-15.2a2.4 2.4 0 0 0 0-1.6C49.8 22.3 41.6 16 32 16z" fill="#fff" />
      <circle cx="32" cy="32" r="9" fill="#4f46e5" />
      <circle cx="35" cy="29" r="3" fill="#fff" />
    </svg>
  )
}
