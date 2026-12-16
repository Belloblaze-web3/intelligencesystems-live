import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentHash } from '../src/server/content/hash';

describe('contentHash', () => {
  it('is stable for unchanged files and changes when a file changes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'isa-content-'));
    mkdirSync(path.join(dir, 'programs'));
    writeFileSync(path.join(dir, 'programs', 'a.yaml'), 'slug: a\n');
    const first = contentHash(dir);
    expect(contentHash(dir)).toBe(first);
    writeFileSync(path.join(dir, 'programs', 'a.yaml'), 'slug: b\n');
    expect(contentHash(dir)).not.toBe(first);
  });

  it('covers the real content directory', () => {
    expect(contentHash()).toMatch(/^[0-9a-f]{64}$/);
  });
});
