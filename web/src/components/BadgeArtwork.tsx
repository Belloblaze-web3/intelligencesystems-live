/**
 * Certified-badge artwork: a classic medallion with ribbon, ring text and the academy emblem.
 * Drawn as SVG so it scales from thumbnail to full size and can be exported.
 */

export type BadgeArtType = 'module' | 'level' | 'program' | 'skill' | 'special';

export interface BadgeArtworkProps {
  type?: BadgeArtType;
  /** Short text printed on the medallion ring, e.g. "CERTIFIED BADGE" or "PROGRAM". */
  caption?: string;
  earned?: boolean;
  className?: string;
  label?: string;
}

const PALETTE: Record<
  BadgeArtType,
  { foil: string[]; ribbon: string; ribbonEdge: string; disc: string; ink: string }
> = {
  module: {
    foil: ['#f3d9a6', '#c28a4a', '#7a4f1c'],
    ribbon: '#1b2a4a',
    ribbonEdge: '#b8913f',
    disc: '#1b2a4a',
    ink: '#f6e7c4',
  },
  level: {
    foil: ['#ffffff', '#c9d3e0', '#7d8796'],
    ribbon: '#1f3f8f',
    ribbonEdge: '#c9d3e0',
    disc: '#132a63',
    ink: '#e8efff',
  },
  program: {
    foil: ['#fbe7ae', '#d4a53f', '#7d5c17'],
    ribbon: '#1b2a4a',
    ribbonEdge: '#d4a53f',
    disc: '#1b2a4a',
    ink: '#fbe7ae',
  },
  skill: {
    foil: ['#cdf3e4', '#3f9c7c', '#1c5a45'],
    ribbon: '#1f5b45',
    ribbonEdge: '#cdf3e4',
    disc: '#1f5b45',
    ink: '#e4f7ee',
  },
  special: {
    foil: ['#fbe7ae', '#d4a53f', '#7d5c17'],
    ribbon: '#2a2a2a',
    ribbonEdge: '#d4a53f',
    disc: '#2a2a2a',
    ink: '#fbe7ae',
  },
};

export function BadgeArtwork({
  type = 'module',
  caption = 'CERTIFIED BADGE',
  earned = false,
  className = '',
  label,
}: BadgeArtworkProps) {
  const p = PALETTE[type] ?? PALETTE.module;
  const id = `badge-${type}`;
  const cx = 100;
  const cy = 132;
  const r = 58;
  const scallops = Array.from({ length: 26 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 26;
    return { x: cx + (r + 1) * Math.cos(angle), y: cy + (r + 1) * Math.sin(angle) };
  });
  const hex = Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    return `${(cx + 30 * Math.cos(angle)).toFixed(2)},${(cy - 6 + 30 * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
  const nodes = [0, 1, 2].map((i) => {
    const angle = (Math.PI * 2 * i) / 3 - Math.PI / 2;
    return [cx + 12 * Math.cos(angle), cy - 6 + 12 * Math.sin(angle)] as const;
  });
  return (
    <svg
      viewBox="0 0 200 232"
      className={`badge-art-svg ${className}`}
      role="img"
      aria-label={label ?? `${caption.toLowerCase()}${earned ? ', earned' : ', not yet earned'}`}
    >
      <defs>
        <linearGradient id={`${id}-ribbon`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.ribbon} stopOpacity={0.75} />
          <stop offset="100%" stopColor={p.ribbon} />
        </linearGradient>
        <radialGradient id={`${id}-foil`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor={p.foil[0]} />
          <stop offset="50%" stopColor={p.foil[1]} />
          <stop offset="100%" stopColor={p.foil[2]} />
        </radialGradient>
        <path
          id={`${id}-arc-top`}
          d={`M ${cx - 40} ${cy - 4} A 42 42 0 0 1 ${cx + 40} ${cy - 4}`}
          fill="none"
        />
        <path
          id={`${id}-arc-bottom`}
          d={`M ${cx - 44} ${cy + 18} A 46 46 0 0 0 ${cx + 44} ${cy + 18}`}
          fill="none"
        />
      </defs>
      {/* Ribbon */}
      <path
        d="M 58 4 L 92 4 L 112 96 L 76 96 Z"
        fill={`url(#${id}-ribbon)`}
        stroke={p.ribbonEdge}
        strokeWidth={1.2}
      />
      <path
        d="M 108 4 L 142 4 L 124 96 L 88 96 Z"
        fill={`url(#${id}-ribbon)`}
        stroke={p.ribbonEdge}
        strokeWidth={1.2}
      />
      <path d="M 58 4 L 70 16 L 92 16 L 92 4" fill="none" stroke={p.ribbonEdge} strokeWidth={1.2} />
      <path d="M 108 4 L 120 16 L 142 16 L 142 4" fill="none" stroke={p.ribbonEdge} strokeWidth={1.2} />
      {/* Medallion */}
      {scallops.map((dot, i) => (
        <circle key={i} cx={dot.x} cy={dot.y} r={4.6} fill={`url(#${id}-foil)`} />
      ))}
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-foil)`} stroke={p.foil[2]} strokeWidth={1} />
      <circle cx={cx} cy={cy} r={r - 7} fill={p.disc} stroke={p.foil[1]} strokeWidth={1} />
      <circle cx={cx} cy={cy} r={r - 11} fill="none" stroke={p.ink} strokeWidth={0.6} opacity={0.5} />
      <text
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontSize={7}
        fill={p.ink}
        letterSpacing={0.6}
        textAnchor="middle"
      >
        <textPath href={`#${id}-arc-top`} startOffset="50%">
          INTELLIGENCE SYSTEMS ACADEMY
        </textPath>
      </text>
      <text
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontSize={7.5}
        fontWeight={700}
        fill={p.ink}
        letterSpacing={0.9}
        textAnchor="middle"
      >
        <textPath href={`#${id}-arc-bottom`} startOffset="50%">
          {caption.toUpperCase()}
        </textPath>
      </text>
      {/* Emblem */}
      <polygon points={hex} fill="none" stroke={p.foil[1]} strokeWidth={2.4} strokeLinejoin="round" />
      <polygon
        points={nodes.map(([nx, ny]) => `${nx.toFixed(2)},${ny.toFixed(2)}`).join(' ')}
        fill="none"
        stroke={p.ink}
        strokeWidth={1.6}
      />
      {nodes.map(([nx, ny], i) => (
        <circle key={i} cx={nx} cy={ny} r={3} fill={p.ink} />
      ))}
    </svg>
  );
}

export default BadgeArtwork;
