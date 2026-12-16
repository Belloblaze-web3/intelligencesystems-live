/**
 * Minimal Markdown → Typst converter for curriculum content (headings, lists, fenced code,
 * tables, inline bold/italic/code/links, paragraphs). Covers every construct used in content/.
 */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[\u005B\u005D#$@*_`<>~]/g, '\\$&');

function inline(text: string): string {
  const re =
    /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:[^)\s]+)\)|(^|[^\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;
  let out = '';
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out += esc(text.slice(last, m.index));
    if (m[1] !== undefined)
      out += `#raw("${m[1].replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")` + String.fromCharCode(0x2060);
    else if (m[2] !== undefined) out += `#strong[${inline(m[2])}]`;
    else if (m[3] !== undefined) out += `#link("${m[4]}")[${inline(m[3])}]`;
    else out += `${m[5]}${inline(m[6]!)}`;
    last = re.lastIndex;
    if (m[0].length === 0) re.lastIndex++;
  }
  out += esc(text.slice(last));
  return out;
}

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));
}

export function mdToTypst(md: string, headingShift = 0): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  const para: string[] = [];
  const flush = () => {
    if (para.length) {
      out.push(inline(para.join(' ')));
      out.push('');
      para.length = 0;
    }
  };
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^\s*```(\S*)/.exec(line);
    if (fence) {
      flush();
      const lang = fence[1] ?? '';
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(
        `#codeblock(${lang ? `"${lang}"` : 'none'}, "${body.join('\n').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`,
      );
      out.push('');
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const level = Math.min(h[1]!.length + headingShift, 5);
      out.push(`#heading(level: ${level})[${inline(h[2]!)}]`);
      out.push('');
      i++;
      continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      flush();
      const rows: string[] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i]!)) rows.push(lines[i++]!);
      const head = cells(rows[0]!);
      const body = rows.slice(rows[1] && /^\|?[\s:|-]+\|?\s*$/.test(rows[1]) ? 2 : 1);
      const table = (rs: string[][]) =>
        `(${rs.map((r) => `(${r.map((c) => `[${inline(c)}]`).join(', ')},)`).join(', ')},)`;
      out.push(`#mdtable(${head.length}, ${table(body.map(cells))}, ${table([head])})`);
      out.push('');
      continue;
    }
    const ul = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (ul) {
      flush();
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^\s*[-*]\s+(.*)$/.exec(lines[i]!);
        if (m) {
          items.push(m[1]!);
          i++;
          continue;
        }
        // continuation line of the same item
        if (lines[i]!.trim() && /^\s{2,}\S/.test(lines[i]!) && items.length) {
          items[items.length - 1] += ' ' + lines[i]!.trim();
          i++;
          continue;
        }
        break;
      }
      out.push(items.map((it) => `- ${inline(it)}`).join('\n'));
      out.push('');
      continue;
    }
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ol) {
      flush();
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^\s*\d+[.)]\s+(.*)$/.exec(lines[i]!);
        if (m) {
          items.push(m[1]!);
          i++;
          continue;
        }
        if (lines[i]!.trim() && /^\s{2,}\S/.test(lines[i]!) && items.length) {
          items[items.length - 1] += ' ' + lines[i]!.trim();
          i++;
          continue;
        }
        break;
      }
      out.push(items.map((it) => `+ ${inline(it)}`).join('\n'));
      out.push('');
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return out.join('\n');
}
