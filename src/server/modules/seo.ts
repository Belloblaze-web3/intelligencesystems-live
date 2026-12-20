import type { AppContext } from '../types';
import { APP_NAME, ISSUER_NAME } from '../../shared/constants';

export interface SeoHead {
  title: string;
  description: string;
  canonical?: string;
  robots: 'index,follow' | 'noindex,follow' | 'noindex,nofollow';
  jsonLd?: Record<string, unknown>[];
  type?: 'website' | 'article';
}

const DEFAULT_DESCRIPTION =
  'Practical, sequential learning in AI, data science, software engineering and growth. Free programs, verifiable credentials, and sponsored internships.';

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const absolute = (ctx: AppContext, path: string) => `${ctx.config.seoOrigin}${path}`;

const STATIC_PAGES: Record<string, { title: string; description: string; index?: boolean }> = {
  '/': { title: `${APP_NAME} — build useful intelligence`, description: DEFAULT_DESCRIPTION },
  '/programs': {
    title: `Curriculum — AI, data and software programs | ${APP_NAME}`,
    description:
      'Ten beginner-to-expert programs: AI, machine learning, generative AI, data science, data engineering, Python, web, cloud, cybersecurity and growth.',
  },
  '/internships': {
    title: `Sponsored internships — learners never pay to apply | ${APP_NAME}`,
    description:
      'Apply to academy internships funded by sponsors and employers. Stipends, mentors and verifiable completion credentials. No fees for learners.',
  },
  '/pricing': {
    title: `Pricing — free courses, Pro and mentor-led cohorts | ${APP_NAME}`,
    description:
      'All programs are free. Pro adds priority capstone review and an AI study coach. Mentor-led cohorts and employer partnerships are priced clearly.',
  },
  '/for-employers': {
    title: `Hire verified talent — for employers and sponsors | ${APP_NAME}`,
    description:
      'Post internship roles, review consented applications, verify credentials through an API, and sponsor stipends. Transparent placement fees; learners never pay.',
  },
  '/cohorts': {
    title: `Mentor-led cohorts | ${APP_NAME}`,
    description:
      'Eight-week mentor-led cohorts with paid seats and sponsored scholarships. Live guidance alongside the free self-paced curriculum.',
  },
  '/store': {
    title: `Courses store — buy and unlock premium courses | ${APP_NAME}`,
    description:
      'Premium, project-based courses from Intelligence Systems Academy. Pay securely on Selar, then unlock lifetime access with your order e-mail or access code.',
  },
  '/credentials': {
    title: `Credentials — certificates and badges | ${APP_NAME}`,
    description:
      'Preview Intelligence Systems Academy certificates and module badges. Credentials are issued securely after verified 100% completion of the required learning and assessments.',
  },
  '/unlock': {
    title: `Unlock your purchase | ${APP_NAME}`,
    description: 'Unlock the course you bought on Selar using your order e-mail or access code.',
    index: false,
  },
  '/verify': {
    title: `Verify a credential | ${APP_NAME}`,
    description:
      'Verify an academy-issued certificate or internship credential by serial number or QR code. Results show status, issue date and expiry.',
    index: false,
  },
  '/terms': {
    title: `Terms of Service | ${APP_NAME}`,
    description:
      'Account rules, payments, refunds, internships and credential terms for Intelligence Systems Academy.',
  },
  '/privacy': {
    title: `Privacy Policy | ${APP_NAME}`,
    description: 'What we store, why, who processes it, and how to access, export or delete your data.',
  },
  '/refunds': {
    title: `Refund Policy | ${APP_NAME}`,
    description:
      '14-day refunds for cohorts and paid courses, subscription cancellation and how refunds are processed.',
  },
  '/policies': {
    title: `Learning and credential policies | ${APP_NAME}`,
    description: 'Assessment integrity, credential issuance, renewal and revocation policies.',
  },
  '/accessibility': {
    title: `Accessibility | ${APP_NAME}`,
    description:
      'Our WCAG 2.2 AA design target, keyboard and screen-reader support, and how to report an issue.',
  },
};

function staticHead(pathname: string): SeoHead {
  const page = STATIC_PAGES[pathname];
  if (page)
    return {
      title: page.title,
      description: page.description,
      canonical: pathname,
      robots: page.index === false ? 'noindex,follow' : 'index,follow',
    };
  return { title: APP_NAME, description: DEFAULT_DESCRIPTION, robots: 'noindex,follow' };
}

/** Builds per-route metadata from the database. Never includes personal data in titles or descriptions. */
export async function headFor(ctx: AppContext, pathname: string): Promise<SeoHead> {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  try {
    const programMatch = /^\/programs\/([a-z0-9-]+)$/.exec(clean);
    if (programMatch) {
      const program = await ctx.db.one<{
        slug: string;
        title: string;
        tagline: string;
        summary: string;
        category: string;
        updated_at: Date;
      }>(
        "SELECT slug, title, tagline, summary, category, updated_at FROM programs WHERE slug = $1 AND status = 'published'",
        [programMatch[1]],
      );
      if (program) {
        const url = absolute(ctx, `/programs/${program.slug}`);
        return {
          title: `${program.title} — free program | ${APP_NAME}`,
          description: program.summary || program.tagline || DEFAULT_DESCRIPTION,
          canonical: `/programs/${program.slug}`,
          robots: 'index,follow',
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'Course',
              name: program.title,
              description: program.summary || program.tagline,
              url,
              provider: { '@type': 'EducationalOrganization', name: ISSUER_NAME, url: absolute(ctx, '/') },
              educationalLevel: 'Beginner to expert',
              inLanguage: 'en',
              isAccessibleForFree: true,
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', category: 'Free access' },
              dateModified: program.updated_at.toISOString().slice(0, 10),
            },
          ],
        };
      }
    }

    const storeMatch = /^\/store\/([a-z0-9-]+)$/.exec(clean);
    if (storeMatch) {
      const product = await ctx.db.one<{
        title: string;
        tagline: string;
        description_md: string;
        price_kobo: number;
      }>(
        'SELECT title, tagline, description_md, price_kobo FROM selar_products WHERE slug = $1 AND is_active',
        [storeMatch[1]],
      );
      if (product)
        return {
          title: `${product.title} | ${APP_NAME} Store`,
          description:
            (
              product.tagline ||
              product.description_md
                .replace(/[#*`>_-]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
            ).slice(0, 160) || DEFAULT_DESCRIPTION,
          canonical: `/store/${storeMatch[1]}`,
          robots: 'index,follow',
        };
      return { ...staticHead('/store'), robots: 'noindex,follow' };
    }

    const lessonMatch = /^\/programs\/([a-z0-9-]+)\/lessons\/([a-z0-9-]+)$/.exec(clean);
    if (lessonMatch) {
      const lesson = await ctx.db.one<{ title: string; summary: string; is_preview: boolean }>(
        `SELECT l.title, l.summary, l.is_preview FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id JOIN programs p ON p.id = lv.program_id
         WHERE p.slug = $1 AND l.slug = $2 AND p.status = 'published'`,
        [lessonMatch[1], lessonMatch[2]],
      );
      if (lesson)
        return {
          title: `${lesson.title} | ${APP_NAME}`,
          description: lesson.summary || DEFAULT_DESCRIPTION,
          canonical: lesson.is_preview ? `/programs/${lessonMatch[1]}/lessons/${lessonMatch[2]}` : undefined,
          robots: lesson.is_preview ? 'index,follow' : 'noindex,follow',
        };
      return { ...staticHead('/programs'), robots: 'noindex,follow' };
    }

    const cohortMatch = /^\/cohorts\/([a-z0-9-]+)$/.exec(clean);
    if (cohortMatch) {
      const cohort = await ctx.db.one<{
        slug: string;
        title: string;
        description_md: string;
        start_date: Date;
        end_date: Date;
        price_cents: number;
        currency: string;
        mentor_name: string;
      }>(
        "SELECT slug, title, description_md, start_date, end_date, price_cents, currency, mentor_name FROM cohorts WHERE slug = $1 AND status <> 'draft'",
        [cohortMatch[1]],
      );
      if (cohort) {
        const description = cohort.description_md
          .replace(/[#*_`>-]+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160);
        return {
          title: `${cohort.title} — mentor-led cohort | ${APP_NAME}`,
          description:
            description ||
            `${cohort.title} is an eight-week mentor-led cohort starting ${cohort.start_date.toISOString().slice(0, 10)}.`,
          canonical: `/cohorts/${cohort.slug}`,
          robots: 'index,follow',
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'Course',
              name: cohort.title,
              description,
              provider: { '@type': 'EducationalOrganization', name: ISSUER_NAME, url: absolute(ctx, '/') },
              hasCourseInstance: {
                '@type': 'CourseInstance',
                courseMode: 'online',
                startDate: cohort.start_date.toISOString().slice(0, 10),
                endDate: cohort.end_date.toISOString().slice(0, 10),
                instructor: cohort.mentor_name ? { '@type': 'Person', name: cohort.mentor_name } : undefined,
              },
              offers: {
                '@type': 'Offer',
                price: (cohort.price_cents / 100).toFixed(2),
                priceCurrency: cohort.currency,
                url: absolute(ctx, `/cohorts/${cohort.slug}`),
              },
            },
          ],
        };
      }
    }

    if (clean === '/internships') {
      const roles = await ctx.db.many<{ slug: string; title: string }>(
        "SELECT slug, title FROM internship_roles WHERE status = 'open' ORDER BY sort_order, title LIMIT 30",
      );
      if (roles.length) {
        const base = staticHead('/internships');
        return {
          ...base,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'ItemList',
              itemListElement: roles.map((role, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                name: role.title,
                url: absolute(ctx, `/internships#${role.slug}`),
              })),
            },
          ],
        };
      }
    }

    if (clean.startsWith('/verify/'))
      return {
        ...staticHead('/verify'),
        title: 'Verify a credential | Intelligence Systems Academy',
        robots: 'noindex,nofollow',
      };
    return staticHead(clean);
  } catch {
    return { ...staticHead(clean), robots: 'noindex,follow' };
  }
}

/** Injects route-specific metadata into the built index.html before it is served to crawlers and browsers. */
export function renderHeadHtml(indexHtml: string, head: SeoHead, ctx: AppContext, pathname: string): string {
  let html = indexHtml
    .replace(/<title>[^<]*<\/title>/i, '')
    .replace(/<meta\s+name="description"[^>]*>/gi, '')
    .replace(/<meta\s+property="og:(?:title|description|image|url)"[^>]*>/gi, '')
    .replace(/<meta\s+name="twitter:(?:title|description|image)"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '');
  const tags: string[] = [
    `<title>${escapeAttribute(head.title)}</title>`,
    `<meta name="description" content="${escapeAttribute(head.description)}">`,
    `<meta name="robots" content="${head.robots}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escapeAttribute(APP_NAME)}">`,
    `<meta property="og:title" content="${escapeAttribute(head.title)}">`,
    `<meta property="og:description" content="${escapeAttribute(head.description)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeAttribute(head.title)}">`,
    `<meta name="twitter:description" content="${escapeAttribute(head.description)}">`,
  ];
  if (head.canonical)
    tags.push(`<link rel="canonical" href="${escapeAttribute(absolute(ctx, head.canonical))}">`);
  const image = `${ctx.config.seoOrigin}/images/hero-students-globe.webp`;
  tags.push(
    `<meta property="og:image" content="${escapeAttribute(image)}">`,
    `<meta name="twitter:image" content="${escapeAttribute(image)}">`,
  );
  if (head.canonical)
    tags.push(`<meta property="og:url" content="${escapeAttribute(absolute(ctx, head.canonical))}">`);
  for (const data of head.jsonLd ?? []) {
    tags.push(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
  }
  html = html.replace(/<\/head>/i, `${tags.join('\n')}\n</head>`);
  void pathname;
  return html;
}

/* ------------------------------------------------------------------ sitemap and robots */

const xmlEscape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export async function sitemapXml(ctx: AppContext): Promise<string> {
  const base = ctx.config.seoOrigin;
  const urls: { loc: string; lastmod?: string; priority: string }[] = [
    ['/', '1.0'],
    ['/programs', '0.9'],
    ['/store', '0.8'],
    ['/internships', '0.8'],
    ['/pricing', '0.7'],
    ['/for-employers', '0.7'],
    ['/cohorts', '0.7'],
    ['/credentials', '0.7'],
    ['/terms', '0.2'],
    ['/privacy', '0.2'],
    ['/refunds', '0.2'],
    ['/policies', '0.3'],
    ['/accessibility', '0.2'],
  ].map(([path, priority]) => ({ loc: `${base}${path}`, priority }));
  const programs = await ctx.db.many<{ slug: string; updated_at: Date }>(
    "SELECT slug, updated_at FROM programs WHERE status = 'published' ORDER BY sort_order, title",
  );
  for (const program of programs)
    urls.push({
      loc: `${base}/programs/${program.slug}`,
      lastmod: program.updated_at.toISOString().slice(0, 10),
      priority: '0.8',
    });
  const cohorts = await ctx.db.many<{ slug: string }>(
    "SELECT slug FROM cohorts WHERE status IN ('enrolling','running','completed') ORDER BY start_date DESC LIMIT 200",
  );
  const storeProducts = await ctx.db.many<{ slug: string; updated_at: Date }>(
    'SELECT slug, updated_at FROM selar_products WHERE is_active ORDER BY sort_order, title',
  );
  for (const product of storeProducts)
    urls.push({
      loc: `${base}/store/${product.slug}`,
      lastmod: product.updated_at.toISOString().slice(0, 10),
      priority: '0.7',
    });
  for (const cohort of cohorts) urls.push({ loc: `${base}/cohorts/${cohort.slug}`, priority: '0.6' });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(
      (url) =>
        `  <url><loc>${xmlEscape(url.loc)}</loc>${url.lastmod ? `<lastmod>${url.lastmod}</lastmod>` : ''}<priority>${url.priority}</priority></url>`,
    )
    .join('\n')}\n</urlset>\n`;
}

export function robotsTxt(ctx: AppContext): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /dashboard',
    'Disallow: /api/',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /employer',
    'Disallow: /pro',
    'Disallow: /verify',
    'Disallow: /unlock',
    'Disallow: /account',
    '',
    `Sitemap: ${ctx.config.seoOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}
