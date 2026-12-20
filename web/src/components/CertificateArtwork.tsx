import { useEffect, useState } from 'react';

/**
 * Classic certificate artwork, drawn as a scalable SVG (A4 landscape, 1123 x 794 units) so it is
 * crisp at any size. The same design is mirrored by the server-side PDF renderer
 * (src/server/modules/credentials.ts), so what students preview is what they receive.
 *
 * Design language: ivory paper, restrained credential-specific colours, engraved borders, guilloche
 * bands, serif typography, a gold foil seal with ribbon and two signature blocks — the layout of an
 * international professional certificate.
 */

export type CertificateArtKind =
  'level' | 'associate' | 'expert-level' | 'completion' | 'expert' | 'internship';

export interface CertificateArtworkProps {
  kind?: CertificateArtKind;
  /** Beginner / intermediate / expert — used for level certificates. */
  level?: 'beginner' | 'intermediate' | 'expert' | null;
  title?: string;
  name?: string;
  /** Real serial for earned credentials; a sample serial is shown for previews. */
  serial?: string | null;
  issuedAt?: string | null;
  expiresAt?: string | null;
  className?: string;
  /** Accessible description override. */
  label?: string;
}

interface KindStyle {
  title: string;
  accent: string;
  accentSoft: string;
  ribbon: string;
  ribbonEdge: string;
  body: string;
}

const GOLD = '#b8913f';
const NAVY = '#1b2a4a';
const PAPER = '#fbf8f0';
const INK = '#2b2b33';
const MUTED = '#6c6552';

export function certificateStyle(kind: CertificateArtKind, level?: string | null): KindStyle {
  switch (kind) {
    case 'level':
      if (level === 'expert') {
        return {
          title: 'Expert Level Certificate',
          // Expert level: plum distinguishes the advanced academic tier from the premium expert award.
          accent: '#713f88',
          accentSoft: '#eadff0',
          ribbon: '#512b68',
          ribbonEdge: '#a875b8',
          body: '#40244f',
        };
      }
      return {
        title: 'Beginner Level Certificate',
        // Skills / beginner: teal signals applied capability and remains legible on ivory paper.
        accent: '#0f6b68',
        accentSoft: '#d8ece8',
        ribbon: '#0a4f54',
        ribbonEdge: '#064145',
        body: '#143b4a',
      };
    case 'associate':
      return {
        title: 'Associate Certificate',
        // Associate: sapphire blue is a conventional professional and academic credential colour.
        accent: '#2759a5',
        accentSoft: '#d9e2f5',
        ribbon: '#1f3f8f',
        ribbonEdge: '#132a63',
        body: NAVY,
      };
    case 'expert-level':
      return {
        title: 'Expert Level Certificate',
        // Expert level: plum distinguishes the advanced academic tier from the premium expert award.
        accent: '#713f88',
        accentSoft: '#eadff0',
        ribbon: '#512b68',
        ribbonEdge: '#a875b8',
        body: '#40244f',
      };
    case 'expert':
      return {
        title: 'Expert Certificate',
        // Premium expert: burgundy conveys distinction without relying on metallic ink alone.
        accent: '#7a2946',
        accentSoft: '#f0dce3',
        ribbon: '#5b1832',
        ribbonEdge: '#b58b3c',
        body: '#4a1831',
      };
    case 'internship':
      return {
        title: 'Certificate of Internship Completion',
        accent: '#2f6b48',
        accentSoft: '#dbe8e1',
        ribbon: '#225438',
        ribbonEdge: '#b8913f',
        body: '#1e4631',
      };
    case 'completion':
    default:
      return {
        // Completion: the academy's classic navy and antique-gold house palette.
        title: 'Certificate of Completion',
        accent: GOLD,
        accentSoft: '#efe4c9',
        ribbon: NAVY,
        ribbonEdge: GOLD,
        body: NAVY,
      };
  }
}

export function sampleSerial(kind: CertificateArtKind): string {
  const prefix =
    kind === 'level' || kind === 'expert-level'
      ? 'L'
      : kind === 'completion'
        ? 'P'
        : kind === 'associate'
          ? 'A'
          : kind === 'expert'
            ? 'E'
            : 'I';
  return `ISA-${prefix}-2026-XXXXXXXXXX`;
}

/** Naive word wrap for SVG text lines. */
function wrap(text: string, maxChars: number, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1]!.slice(0, Math.max(0, maxChars - 1))}…`;
    return kept;
  }
  return lines;
}

function formatDay(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function guilloche(baseY: number, amplitude: number, phase: number): string {
  let path = `M 60 ${baseY}`;
  for (let x = 60; x <= 1063; x += 6) {
    const y = baseY + amplitude * Math.sin(x / 17 + phase);
    path += ` L ${x} ${y.toFixed(2)}`;
  }
  return path;
}

function Corner({ x, y, sx, sy, color }: { x: number; y: number; sx: 1 | -1; sy: 1 | -1; color: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${sx} ${sy})`} fill="none" stroke={color}>
      <path d="M 0 70 C 0 30 30 0 70 0" strokeWidth={2.4} />
      <path d="M 10 58 C 10 32 32 10 58 10" strokeWidth={1.1} />
      <path d="M 22 46 C 26 30 30 26 46 22 C 40 34 34 40 22 46 Z" strokeWidth={0.9} />
      <circle cx={60} cy={60} r={3.2} fill={color} stroke="none" />
      <circle cx={60} cy={60} r={6.5} strokeWidth={0.8} />
    </g>
  );
}

/** Academy emblem: hexagonal system with a three-node neural core (matches the PDF mark). */
function Emblem({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  const hex = Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    return `${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
  const nodeR = r * 0.36;
  const nodes = [0, 1, 2].map((i) => {
    const angle = (Math.PI * 2 * i) / 3 - Math.PI / 2;
    return [cx + nodeR * Math.cos(angle), cy + nodeR * Math.sin(angle)] as const;
  });
  return (
    <g>
      <polygon points={hex} fill="none" stroke={color} strokeWidth={r * 0.08} strokeLinejoin="round" />
      <circle
        cx={cx}
        cy={cy}
        r={r * 0.62}
        fill="none"
        stroke={color}
        strokeWidth={r * 0.035}
        opacity={0.55}
      />
      <polygon
        points={nodes.map(([nx, ny]) => `${nx.toFixed(2)},${ny.toFixed(2)}`).join(' ')}
        fill="none"
        stroke={NAVY}
        strokeWidth={r * 0.06}
        strokeLinejoin="round"
      />
      {nodes.map(([nx, ny], i) => (
        <circle key={i} cx={nx} cy={ny} r={r * 0.11} fill={NAVY} />
      ))}
    </g>
  );
}

/** Gold foil seal: scalloped rosette, ring text and ribbon tails. */
function Seal({ cx, cy, r, style, id }: { cx: number; cy: number; r: number; style: KindStyle; id: string }) {
  const scallops = Array.from({ length: 28 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 28;
    return { x: cx + (r - 1) * Math.cos(angle), y: cy + (r - 1) * Math.sin(angle) };
  });
  const ribbonTop = cy + r * 0.55;
  const ribbonBottom = cy + r * 1.95;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-foil`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#f6dfa4" />
          <stop offset="45%" stopColor={GOLD} />
          <stop offset="100%" stopColor="#7d5c17" />
        </radialGradient>
      </defs>
      {/* Ribbon tails */}
      <path
        d={`M ${cx - r * 0.55} ${ribbonTop} L ${cx - r * 0.75} ${ribbonBottom} L ${cx - r * 0.45} ${ribbonBottom - r * 0.18} L ${cx - r * 0.15} ${ribbonBottom} L ${cx - r * 0.25} ${ribbonTop} Z`}
        fill={style.ribbon}
        stroke={style.ribbonEdge}
        strokeWidth={1}
      />
      <path
        d={`M ${cx + r * 0.55} ${ribbonTop} L ${cx + r * 0.25} ${ribbonBottom} L ${cx + r * 0.15} ${ribbonBottom} L ${cx + r * 0.45} ${ribbonBottom - r * 0.18} L ${cx + r * 0.75} ${ribbonBottom} L ${cx + r * 0.55} ${ribbonTop} Z`}
        fill={style.ribbon}
        stroke={style.ribbonEdge}
        strokeWidth={1}
      />
      {scallops.map((dot, i) => (
        <circle key={i} cx={dot.x} cy={dot.y} r={r * 0.075} fill={`url(#${id}-foil)`} />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.93} fill={`url(#${id}-foil)`} stroke="#7d5c17" strokeWidth={1} />
      <circle
        cx={cx}
        cy={cy}
        r={r * 0.74}
        fill="none"
        stroke="#6a4d12"
        strokeWidth={1.2}
        strokeDasharray="3 2.2"
      />
      <circle cx={cx} cy={cy} r={r * 0.6} fill="none" stroke="#6a4d12" strokeWidth={0.8} />
      <text
        x={cx}
        y={cy - r * 0.12}
        textAnchor="middle"
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontWeight={700}
        fontSize={r * 0.46}
        fill="#3b2a06"
        letterSpacing={1}
      >
        ISA
      </text>
      <text
        x={cx}
        y={cy + r * 0.3}
        textAnchor="middle"
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontSize={r * 0.12}
        fill="#3b2a06"
        letterSpacing={r * 0.03}
      >
        OFFICIAL SEAL
      </text>
    </g>
  );
}

function Signature({
  cx,
  y,
  role,
  org,
  color,
}: {
  cx: number;
  y: number;
  role: string;
  org: string;
  color: string;
}) {
  return (
    <g textAnchor="middle">
      <path
        d={`M ${cx - 120} ${y} C ${cx - 60} ${y - 4} ${cx + 60} ${y + 4} ${cx + 120} ${y - 1}`}
        stroke={color}
        strokeWidth={1.2}
        fill="none"
      />
      <text
        x={cx}
        y={y - 12}
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontStyle="italic"
        fontSize={22}
        fill={INK}
      >
        {role}
      </text>
      <text
        x={cx}
        y={y + 18}
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontSize={9.5}
        fill={MUTED}
        letterSpacing={2}
      >
        {org}
      </text>
    </g>
  );
}

export function CertificateArtwork({
  kind = 'completion',
  level = null,
  title = 'Program',
  name = 'Your name',
  serial = null,
  issuedAt = null,
  expiresAt = null,
  className = '',
  label,
}: CertificateArtworkProps) {
  const style = certificateStyle(kind, level);
  const id = `cert-${kind}-${(title + name).replace(/\W+/g, '').slice(0, 24)}`;
  const serialText = serial ?? sampleSerial(kind);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const origin = typeof window === 'undefined' ? '' : window.location.origin;
    const url = serial ? `${origin}/verify/${encodeURIComponent(serial)}` : `${origin}/verify`;
    import('qrcode')
      .then((mod) =>
        mod.toDataURL(url, {
          margin: 0,
          width: 240,
          errorCorrectionLevel: 'M',
          color: { dark: '#1b2a4a', light: PAPER },
        }),
      )
      .then((data) => {
        if (!cancelled) setQr(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [serial]);

  const titleLines = wrap(title, title.length > 70 ? 46 : 70, 2);
  const titleSize = title.length > 70 ? 22 : 30;
  const nameLines = wrap(name, 30, 1);
  const nameSize = name.length > 24 ? 34 : name.length > 16 ? 40 : 48;
  const statementY = titleLines.length > 1 ? 434 : 446;
  const titleTop = statementY + 22;
  const lineHeight = titleSize * 1.25;
  const lastTitleY = titleTop + (titleLines.length - 1) * lineHeight;
  const closingY = lastTitleY + titleSize + 22;

  return (
    <svg
      viewBox="0 0 1123 794"
      className={`cert-art ${className}`}
      role="img"
      aria-label={
        label ??
        `${style.title} preview for ${title}${serial ? `, serial ${serialText}` : ', not yet issued'}`
      }
      preserveAspectRatio="xMidYMid meet"
    >
      <rect width={1123} height={794} fill={PAPER} />
      <rect x={50} y={50} width={1023} height={694} fill={style.accentSoft} opacity={0.2} />
      {/* Engraved borders */}
      <rect x={20} y={20} width={1083} height={754} fill="none" stroke={style.body} strokeWidth={3} />
      <rect x={34} y={34} width={1055} height={726} fill="none" stroke={style.accent} strokeWidth={1.6} />
      <rect
        x={44}
        y={44}
        width={1035}
        height={706}
        fill="none"
        stroke={style.body}
        strokeWidth={0.7}
        opacity={0.55}
      />
      {/* Guilloche bands */}
      <g fill="none" stroke={style.accent} opacity={0.35}>
        <path d={guilloche(56, 2.6, 0)} strokeWidth={0.7} />
        <path d={guilloche(60, 2.6, Math.PI)} strokeWidth={0.7} />
        <path d={guilloche(738, 2.6, 0)} strokeWidth={0.7} />
        <path d={guilloche(734, 2.6, Math.PI)} strokeWidth={0.7} />
      </g>
      {/* Corner flourishes */}
      <Corner x={52} y={52} sx={1} sy={1} color={style.accent} />
      <Corner x={1071} y={52} sx={-1} sy={1} color={style.accent} />
      <Corner x={52} y={742} sx={1} sy={-1} color={style.accent} />
      <Corner x={1071} y={742} sx={-1} sy={-1} color={style.accent} />

      <Emblem cx={561.5} cy={108} r={36} color={style.accent} />
      <text
        x={561.5}
        y={176}
        textAnchor="middle"
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontWeight={600}
        fontSize={23}
        fill={NAVY}
        letterSpacing={5.5}
      >
        INTELLIGENCE SYSTEMS ACADEMY
      </text>
      <text
        x={561.5}
        y={198}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontStyle="italic"
        fontSize={15}
        fill={MUTED}
        letterSpacing={1.5}
      >
        Learn · Build · Innovate
      </text>

      <text
        x={561.5}
        y={268}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontWeight={700}
        fontSize={54}
        fill={style.body}
        letterSpacing={0.5}
      >
        {style.title}
      </text>
      {/* Ornamental rule */}
      <g stroke={style.accent} fill={style.accent}>
        <line x1={421} y1={290} x2={541} y2={290} strokeWidth={1} />
        <line x1={582} y1={290} x2={702} y2={290} strokeWidth={1} />
        <path d="M 561.5 282 L 569 290 L 561.5 298 L 554 290 Z" />
        <circle cx={531} cy={290} r={1.8} />
        <circle cx={592} cy={290} r={1.8} />
      </g>

      <text
        x={561.5}
        y={334}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontStyle="italic"
        fontSize={20}
        fill={MUTED}
      >
        This is to certify that
      </text>
      <text
        x={561.5}
        y={392}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontWeight={700}
        fontSize={nameSize}
        fill={style.accent === GOLD ? '#7a5a14' : style.accent}
        letterSpacing={0.6}
      >
        {nameLines[0]}
      </text>
      <g stroke={style.accent}>
        <line x1={361} y1={408} x2={761} y2={408} strokeWidth={0.9} />
        <line x1={401} y1={412} x2={721} y2={412} strokeWidth={0.5} opacity={0.6} />
      </g>

      <text
        x={561.5}
        y={statementY}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontSize={19}
        fill={INK}
      >
        has successfully completed all prescribed requirements of the
      </text>
      {titleLines.map((line, index) => (
        <text
          key={index}
          x={561.5}
          y={titleTop + index * lineHeight}
          textAnchor="middle"
          fontFamily="'Cormorant Garamond', Georgia, serif"
          fontWeight={700}
          fontStyle="italic"
          fontSize={titleSize}
          fill={style.body}
        >
          {line}
        </text>
      ))}
      <text
        x={561.5}
        y={closingY}
        textAnchor="middle"
        fontFamily="'Cormorant Garamond', Georgia, serif"
        fontSize={16}
        fill={MUTED}
      >
        at 100% completion of every lesson, assessment, quiz, test and examination.
      </text>

      <Signature
        cx={320}
        y={636}
        role="Director of Learning"
        org="INTELLIGENCE SYSTEMS ACADEMY"
        color={style.accent}
      />
      <Signature cx={803} y={636} role="Registrar" org="OFFICE OF THE REGISTRAR" color={style.accent} />
      <Seal cx={561.5} cy={632} r={54} style={style} id={id} />

      {/* Credential record */}
      <g fontFamily="'Cormorant Garamond', Georgia, serif" fill={INK}>
        <text
          x={150}
          y={668}
          fontFamily="Cinzel, 'Times New Roman', serif"
          fontSize={8.5}
          fill={MUTED}
          letterSpacing={2}
        >
          CREDENTIAL ID
        </text>
        <text
          x={150}
          y={688}
          fontFamily="'Courier New', monospace"
          fontWeight={700}
          fontSize={14}
          fill={NAVY}
        >
          {serialText}
        </text>
        <text x={150} y={708} fontSize={12} fill={MUTED}>
          Issued {formatDay(issuedAt, '—')} · Valid until {formatDay(expiresAt, '—')}
        </text>
        <text x={150} y={726} fontSize={11} fill={MUTED}>
          Verify authenticity online · Registry signed with Ed25519
        </text>
      </g>
      <rect x={890} y={630} width={92} height={92} fill={PAPER} stroke={style.accent} strokeWidth={0.8} />
      {qr && <image href={qr} x={896} y={636} width={80} height={80} />}
      <text
        x={936}
        y={739}
        textAnchor="middle"
        fontFamily="Cinzel, 'Times New Roman', serif"
        fontSize={8}
        fill={MUTED}
        letterSpacing={1.5}
      >
        SCAN TO VERIFY
      </text>
    </svg>
  );
}

export default CertificateArtwork;
