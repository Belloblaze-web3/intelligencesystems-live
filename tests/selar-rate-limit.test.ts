import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupHarness, seedSampleProgram, createStaff, api, type Harness, teardownHarness } from './helpers';

/** Access-code guessing is rate limited per IP in production; this harness keeps the limiter on. */
let h: Harness;
beforeAll(async () => {
  h = await setupHarness({ RATE_LIMIT_DISABLED: 'false' });
  await seedSampleProgram(h);
  await createStaff(h, 'admin');
});
afterAll(async () => teardownHarness(h));

describe('selar unlock rate limiting', () => {
  it('returns 429 after too many unlock attempts', async () => {
    const codes = new Set<number>();
    for (let i = 0; i < 16; i++) {
      const res = await api(h, null, 'POST', '/api/v1/selar/unlock', {
        productSlug: 'sample-program-selar',
        code: `AAAA-BBBB-C${String(i).padStart(3, '0')}`,
      });
      codes.add(res.statusCode);
    }
    expect(codes.has(429)).toBe(true);
  });
});
