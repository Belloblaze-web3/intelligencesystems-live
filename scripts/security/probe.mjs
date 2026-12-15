// Production-mode HTTP hardening probes. Usage: node scripts/security/probe.mjs <baseUrl> <expectedOrigin> https://academy.example.org
const BASE = process.argv[2] ?? 'http://localhost:3200';
const ORIGIN = process.argv[3] ?? 'https://academy.example.org';
let failures = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!cond) failures++;
};
const req = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { redirect: 'manual', ...opts });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
};

// 1. Headers
{
  const r = await req('/');
  ok('home 200', r.status === 200, String(r.status));
  ok('x-powered-by hidden', !r.headers.get('x-powered-by'));
  ok('nosniff', r.headers.get('x-content-type-options') === 'nosniff');
  ok(
    'frame-ancestors none',
    (r.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'none'"),
  );
  ok('HSTS present', (r.headers.get('strict-transport-security') ?? '').includes('max-age='));
  ok('referrer-policy', !!r.headers.get('referrer-policy'));
  ok(
    'permissions-policy',
    !!r.headers.get('permissions-policy'),
    r.headers.get('permissions-policy') ?? 'missing',
  );
  ok(
    'cache-control no-store on API',
    (await req('/api/v1/meta')).headers.get('cache-control') === 'no-store',
  );
}
// 2. Methods
import { execFileSync } from 'node:child_process';
for (const m of ['TRACE', 'TRACK']) {
  let code = '000';
  try {
    code = execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-X', m, BASE + '/'], {
      encoding: 'utf8',
    }).trim();
  } catch {}
  ok(`${m} not allowed`, code !== '200', code);
}
{
  const r = await req('/api/v1/meta', { method: 'DELETE' });
  ok('DELETE /meta not 2xx', r.status >= 400, String(r.status));
}
// 3. Path traversal
for (const p of [
  '/../../etc/passwd',
  '/..%2f..%2fetc%2fpasswd',
  '/%2e%2e%2f%2e%2e%2fetc%2fpasswd',
  '/web/dist/../../../etc/passwd',
  '/static/..%2f..%2fpackage.json',
  '/.env',
  '/package.json',
  '/server.js',
  '/dist/server/index.js',
]) {
  const r = await req(p);
  ok(
    `traversal blocked ${p}`,
    !r.text.includes('root:x:') && !r.text.includes('"dependencies"') && !r.text.includes('APP_SECRET'),
    String(r.status),
  );
}
// 4. SQL injection / XSS in query strings
{
  const r = await req(`/api/v1/programs?q=${encodeURIComponent("' OR 1=1--")}`);
  // A 403 means an edge WAF (e.g. Cloudflare in front of Render) blocked the payload before the app saw it.
  ok(
    'SQLi q -> 200 safe JSON or blocked 403',
    (r.status === 200 && r.text.startsWith('{')) || r.status === 403,
    String(r.status),
  );
  const x = await req(`/api/v1/programs?q=${encodeURIComponent('<script>alert(1)</script>')}`);
  ok('XSS q not reflected raw', !x.text.includes('<script>alert(1)</script>'));
  const cat = await req(`/api/v1/programs?category=${encodeURIComponent("x' OR '1'='1")}`);
  ok('SQLi category safe', cat.status === 200 && cat.text.startsWith('{'), String(cat.status));
  const bad = await req('/api/v1/programs/' + encodeURIComponent("' OR 1=1--"));
  ok('SQLi slug -> 404 json or blocked 403', bad.status === 404 || bad.status === 403, String(bad.status));
}
// 5. Body handling
{
  const r = await req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: '{not json',
  });
  ok('invalid JSON -> 400', r.status === 400, String(r.status));
  const big = await req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(1_200_000) }),
  });
  ok('oversized body rejected', big.status === 413 || big.status === 400, String(big.status));
  const noOrigin = await req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.co', password: 'Wrong-Password-123' }),
  });
  ok(
    'login without Origin: JSON-only API needs no preflight, invalid creds 401 (documented)',
    noOrigin.status === 401,
    String(noOrigin.status),
  );
  const evil = await req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ email: 'a@b.co', password: 'Wrong-Password-123' }),
  });
  ok('login with foreign Origin rejected', evil.status === 403, String(evil.status));
}
// 6. Test hooks must not exist
for (const p of ['/api/v1/test/mails', '/api/v1/test/last-mail?to=a@b.co', '/api/v1/test/flush-outbox']) {
  const r = await req(p, {
    method: p.includes('flush') ? 'POST' : 'GET',
    headers: { 'x-test-token': 'test-hooks-token', origin: ORIGIN },
  });
  ok(`test hook absent ${p}`, r.status === 404, String(r.status));
}
// 7. Auth/session cookie flags + CSRF
{
  const email = `probe-${Date.now()}@example.org`;
  const r = await req('/api/v1/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({
      name: 'Probe User',
      email,
      password: 'Correct-Horse-Battery-9',
      acceptTerms: true,
      acceptPrivacy: true,
    }),
  });
  const cookies = r.headers.getSetCookie?.() ?? [];
  const sid = cookies.find((c) => c.includes('isa_sid'));
  ok('register 201', r.status === 201, String(r.status));
  ok(
    'session cookie __Host- + Secure + HttpOnly + SameSite',
    !!sid &&
      sid.startsWith('__Host-isa_sid=') &&
      /Secure/i.test(sid) &&
      /HttpOnly/i.test(sid) &&
      /SameSite=Lax/i.test(sid),
    sid ?? 'no cookie',
  );
  ok('no password/hash in response', !r.text.includes('password_hash') && !r.text.includes('scrypt'));
  const cookieHeader = sid ? sid.split(';')[0] : '';
  const csrf = /"csrfToken":"[A-Za-z0-9_-]{20,}"/.test(r.text);
  ok('csrf token issued', !!csrf);
  // POST without CSRF header
  const noCsrf = await req('/api/v1/me', {
    method: 'PATCH',
    headers: { cookie: cookieHeader, origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'X' }),
  });
  ok('PATCH without CSRF rejected', noCsrf.status === 403 || noCsrf.status === 401, String(noCsrf.status));
  // GET protected with cookie
  const me = await req('/api/v1/me', { headers: { cookie: cookieHeader } });
  ok('GET /me with cookie 200', me.status === 200, String(me.status));
  // Admin area
  const admin = await req('/api/v1/admin/stats', { headers: { cookie: cookieHeader } });
  ok('learner blocked from admin', admin.status === 403 || admin.status === 404, String(admin.status));
  // IDOR: someone else's certificate data
  const orders = await req('/api/v1/me/orders', { headers: { cookie: cookieHeader } });
  ok('unverified learner cannot read orders', orders.status === 403, String(orders.status));
}
// 8. Error envelope does not leak stack traces
{
  const r = await req('/api/v1/nope');
  ok('404 json envelope, no stack', r.status === 404 && !/at \w+ \(/.test(r.text), r.text.slice(0, 80));
  const r2 = await req('/api/v1/verify/%00/x');
  ok('null byte path safe', r2.status < 500, String(r2.status));
}
// 9. Login rate limiting (15 per 15 min per route)
{
  let last = 0;
  for (let i = 0; i < 20; i++) {
    const r = await req('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: `rl-${Date.now()}-${i}@example.org`, password: 'Wrong-Password-123' }),
    });
    last = r.status;
    if (r.status === 429) break;
  }
  ok('login rate limited (429)', last === 429, String(last));
}
// 10. CORS: no wildcard
{
  const r = await req('/api/v1/meta', { headers: { origin: 'https://evil.example' } });
  ok('no permissive CORS header', r.headers.get('access-control-allow-origin') !== '*');
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PROBES PASSED');
process.exit(failures ? 1 : 0);
