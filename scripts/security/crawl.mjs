// Crawls the seeded app (anonymous, learner, admin) looking for broken internal links, console errors,
// failed network requests and missing accessible names. Run against http://localhost:3100.
import { chromium, devices } from 'playwright';

const BASE = process.env.CRAWL_BASE ?? 'http://localhost:3100';
const browser = await chromium.launch();
const problems = [];

async function crawl(label, viewport, setup) {
  const ctx = await browser.newContext(
    viewport ? { ...viewport } : { viewport: { width: 1440, height: 900 } },
  );
  const page = await ctx.newPage();
  const seen = new Set();
  const queue = [
    '/',
    '/programs',
    '/internships',
    '/verify',
    '/login',
    '/register',
    '/terms',
    '/privacy',
    '/accessibility',
    '/learning-policies',
    '/nope-404',
  ];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|404 \(Not Found\)/.test(m.text()))
      problems.push(`${label} console: ${m.text().slice(0, 160)} @${page.url()}`);
  });
  page.on('pageerror', (e) => problems.push(`${label} pageerror: ${String(e).slice(0, 160)} @${page.url()}`));
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`${label} ${r.status()} ${r.url()}`);
  });
  if (setup) await setup(page, ctx);
  while (queue.length && seen.size < 120) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const res = await page.goto(BASE + path, { waitUntil: 'networkidle' });
    if (res && res.status() === 404 && !path.includes('nope-404'))
      problems.push(`${label} link 404: ${path}`);
    await page.waitForTimeout(150);
    const links = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const href of links) {
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('http')) continue;
      if (href.startsWith('/api/')) continue;
      const clean = href.split('#')[0];
      if (clean && !seen.has(clean)) queue.push(clean);
    }
    const unnamed = await page.$$eval('button, a[href]', (els) =>
      els
        .filter((el) => {
          const name = (el.getAttribute('aria-label') || el.textContent || '').trim();
          const title = (el.getAttribute('title') || '').trim();
          const label = el.getAttribute('aria-labelledby');
          return !name && !title && !label;
        })
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    for (const u of unnamed) problems.push(`${label} unnamed control @${path}: ${u}`);
  }
  console.log(`${label}: visited ${seen.size} routes`);
  await ctx.close();
}

const learner = {
  email: process.env.CRAWL_LEARNER_EMAIL ?? 'learner@example.com',
  password: process.env.CRAWL_LEARNER_PASSWORD ?? 'Learner-demo-2026!',
};
const admin = {
  email: process.env.CRAWL_ADMIN_EMAIL ?? 'admin@example.com',
  password: process.env.CRAWL_ADMIN_PASSWORD ?? 'Admin-Password-2026!',
};
const doLogin = (creds) => async (page) => {
  await page.goto(BASE + '/login');
  await page.getByLabel('Email address').fill(creds.email);
  await page.getByLabel(/^Password/).fill(creds.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/dashboard/);
};

await crawl('anonymous', null);
await crawl('learner', null, doLogin(learner));
await crawl('admin', null, async (page, ctx) => {
  await doLogin(admin)(page);
  await page.goto(BASE + '/programs/python-programming');
});
await crawl('learner-mobile', devices['Pixel 7'], doLogin(learner));
await browser.close();
console.log(
  problems.length
    ? `PROBLEMS (${problems.length}):\n${[...new Set(problems)].slice(0, 40).join('\n')}`
    : 'NO PROBLEMS FOUND',
);
