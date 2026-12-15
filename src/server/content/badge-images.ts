import { createHash } from 'node:crypto';

const PALETTES: Record<string, [string, string]> = {
  module: ['#7067ff', '#62e7ff'],
  skill: ['#b8f57a', '#62e7ff'],
  level: ['#ffb86b', '#7067ff'],
  program: ['#ff8ad8', '#7067ff'],
  special: ['#ffd166', '#ff8ad8'],
};

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char] ?? char);
}

function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : name.slice(0, 2)).toUpperCase();
}

/** Deterministic SVG badge artwork used when a badge has no custom image. */
export function badgeSvg(input: { name: string; kind: string; slug: string }): string {
  const [start, end] = PALETTES[input.kind] ?? PALETTES.skill!;
  const hue = parseInt(createHash('sha1').update(input.slug).digest('hex').slice(0, 4), 16) % 360;
  const id = createHash('sha1').update(input.slug).digest('hex').slice(0, 6);
  const label = escapeXml(input.name.length > 26 ? `${input.name.slice(0, 24)}...` : input.name);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" role="img" aria-label="${escapeXml(input.name)} badge">
  <defs>
    <linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient>
    <filter id="s${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000" flood-opacity=".35"/></filter>
  </defs>
  <g filter="url(#s${id})">
    <polygon fill="#0e1435" points="128,10 226,66 226,190 128,246 30,190 30,66"/>
    <polygon fill="url(#g${id})" points="128,22 216,73 216,183 128,234 40,183 40,73" opacity=".95"/>
    <polygon fill="#0e1435" points="128,42 198,83 198,173 128,214 58,173 58,83" opacity=".82"/>
    <circle cx="128" cy="112" r="44" fill="url(#g${id})" opacity=".9"/>
    <text x="128" y="126" text-anchor="middle" font-family="Space Grotesk, Arial, sans-serif" font-size="34" font-weight="700" fill="#070a22">${escapeXml(initials(input.name))}</text>
    <text x="128" y="184" text-anchor="middle" font-family="DM Sans, Arial, sans-serif" font-size="13" font-weight="600" fill="#f4f6ff">${label}</text>
  </g>
  <circle cx="128" cy="112" r="44" fill="none" stroke="hsl(${hue} 90% 70%)" stroke-width="2" opacity=".8"/>
</svg>
`;
}
