import { useId } from 'react';

/**
 * Intelligence Systems Academy mark.
 * A hexagonal "system" shell encloses a three-node neural core with an orbit ring: the three nodes
 * stand for Learn → Build → Verify. Vector only, so it stays sharp at any size.
 */
export function BrandMark({ size = 34, glow = true }: { size?: number; glow?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const shell = `shell-${id}`;
  const core = `core-${id}`;
  const grad = `grad-${id}`;
  return (
    <svg
      className="brand-mark-svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Intelligence Systems Academy"
      focusable="false"
    >
      <defs>
        <linearGradient id={shell} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7cc7ff" />
          <stop offset="0.55" stopColor="#4f7cff" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id={core} x1="18" y1="18" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#b8f57a" />
          <stop offset="1" stopColor="#5ef2d0" />
        </linearGradient>
        <radialGradient id={grad} cx="0.5" cy="0.4" r="0.6">
          <stop offset="0" stopColor="#4f7cff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#4f7cff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {glow && <circle cx="32" cy="30" r="30" fill={`url(#${grad})`} />}
      <path
        d="M32 5.5 54.5 18.75v26.5L32 58.5 9.5 45.25v-26.5L32 5.5Z"
        fill="none"
        stroke={`url(#${shell})`}
        strokeWidth="3.4"
        strokeLinejoin="round"
      />
      <ellipse
        cx="32"
        cy="32"
        rx="19"
        ry="8"
        fill="none"
        stroke="#7cc7ff"
        strokeOpacity="0.55"
        strokeWidth="1.6"
        transform="rotate(-28 32 32)"
      />
      <path
        d="M32 20.5 41.5 37H22.5L32 20.5Z"
        fill="none"
        stroke={`url(#${core})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="20.5" r="3.2" fill="#b8f57a" />
      <circle cx="41.5" cy="37" r="3.2" fill="#5ef2d0" />
      <circle cx="22.5" cy="37" r="3.2" fill="#e8ff9c" />
    </svg>
  );
}

/** Full wordmark: mark + INTELLIGENCE SYSTEMS / ACADEMY. */
export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand-lockup ${compact ? 'compact' : ''}`}>
      <BrandMark size={compact ? 30 : 36} />
      <span className="brand-wordmark">
        <b>INTELLIGENCE</b>
        <span>SYSTEMS ACADEMY</span>
      </span>
    </span>
  );
}
