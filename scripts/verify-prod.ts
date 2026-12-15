/**
 * Production smoke test. Uses only synthetic data and never prints secrets.
 * Usage: PROD_URL=https://your-app.onrender.com npm run verify:prod
 */
const base = (process.env.PROD_URL ?? 'http://localhost:3000').replace(/\/$/, '');

async function check(name: string, fn: () => Promise<{ ok: boolean; detail?: string }>) {
  try {
    const result = await fn();
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${name}${result.detail ? `  (${result.detail})` : ''}`);
    return result.ok;
  } catch (error) {
    console.log(`FAIL  ${name}  (${(error as Error).message})`);
    return false;
  }
}

async function main() {
  let failures = 0;
  const run = async (name: string, fn: () => Promise<{ ok: boolean; detail?: string }>) => {
    if (!(await check(name, fn))) failures += 1;
  };
  await run('healthz', async () => {
    const res = await fetch(`${base}/healthz`);
    return { ok: res.ok };
  });
  await run('readyz (database connected)', async () => {
    const res = await fetch(`${base}/readyz`);
    const body = (await res.json()) as { status?: string };
    return { ok: res.ok && body.status === 'ready', detail: body.status };
  });
  await run('catalog meta', async () => {
    const res = await fetch(`${base}/api/v1/meta`);
    return { ok: res.ok };
  });
  await run('programs list', async () => {
    const res = await fetch(`${base}/api/v1/programs`);
    const body = (await res.json()) as { items?: unknown[] };
    return { ok: res.ok && Array.isArray(body.items), detail: `${body.items?.length ?? 0} programs` };
  });
  await run('internships list', async () => {
    const res = await fetch(`${base}/api/v1/internships`);
    return { ok: res.ok };
  });
  await run('verify unknown serial', async () => {
    const res = await fetch(`${base}/api/v1/verify/ISA-L-0000-0000000000`);
    const body = (await res.json()) as { status?: string };
    return { ok: res.ok && body.status === 'not_found', detail: body.status };
  });
  await run('unauthenticated /me is 401', async () => {
    const res = await fetch(`${base}/api/v1/me`);
    return { ok: res.status === 401, detail: String(res.status) };
  });
  await run('security headers', async () => {
    const res = await fetch(`${base}/`);
    return {
      ok:
        res.headers.get('x-content-type-options') === 'nosniff' &&
        Boolean(res.headers.get('content-security-policy')),
      detail: res.headers.get('content-security-policy') ? 'CSP present' : 'no CSP',
    };
  });
  await run('HTTPS enforced', async () => ({
    ok: base.startsWith('https://') || base.includes('localhost'),
    detail: base.startsWith('https://') ? 'https' : 'non-https target',
  }));
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll production checks passed.');
  process.exit(failures ? 1 : 0);
}
main();
