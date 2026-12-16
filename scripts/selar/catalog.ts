/**
 * Selar catalogue for the course guides: price in naira, launch wave and store copy.
 * Prices follow demand for Nigerian learners (launch range ₦2,500–₦12,500), from a 2026 demand review:
 * AI/generative AI (#1, AI micro-credential enrolments +93% in Nigeria), data science (#2), cybersecurity
 * (#3), cloud (#4), software/web (#5). Python is the gateway language for AI and data. Digital marketing
 * is high-volume SME demand with a low price floor on Selar.
 */
export interface GuideEntry {
  slug: string;
  priceNaira: number;
  wave: 1 | 2;
  hot: boolean;
  /** One-line promise shown on Selar and in the store. */
  promise: string;
  /** Extra outcomes for "What you will learn" (shown after the curriculum-derived ones). */
  extras?: string[];
  /** Public Selar checkout link once the listing is live. */
  selarUrl?: string;
}

export const GUIDE_CATALOG: GuideEntry[] = [
  {
    slug: 'generative-ai-llm',
    selarUrl: 'https://selar.co/7y3p686641',
    priceNaira: 12_500,
    wave: 1,
    hot: true,
    promise: 'Build useful, safe and measurable products with large language models.',
  },
  {
    slug: 'artificial-intelligence',
    selarUrl: 'https://selar.co/m57747749u',
    priceNaira: 12_500,
    wave: 1,
    hot: true,
    promise: 'Understand how intelligent systems reason, learn and decide — and build with them responsibly.',
  },
  {
    slug: 'data-science-analytics',
    selarUrl: 'https://selar.co/42p1977761',
    priceNaira: 9_900,
    wave: 1,
    hot: true,
    promise: 'Turn messy data into clear insight: statistics, analysis, visualisation and storytelling.',
  },
  {
    slug: 'python-programming',
    selarUrl: 'https://selar.co/9347631j37',
    priceNaira: 7_900,
    wave: 1,
    hot: true,
    promise: 'From first script to tested, professional Python: the most in-demand programming skill.',
  },
  {
    slug: 'cybersecurity-foundations',
    selarUrl: 'https://selar.co/79fkyl8824',
    priceNaira: 8_900,
    wave: 1,
    hot: true,
    promise: 'Understand threats, defend systems and respond to incidents with confidence.',
  },
  {
    slug: 'machine-learning',
    selarUrl: 'https://selar.co/9722995ha1',
    priceNaira: 7_500,
    wave: 2,
    hot: false,
    promise: 'Train, evaluate and deploy machine-learning models that hold up in the real world.',
  },
  {
    slug: 'web-development',
    selarUrl: 'https://selar.co/477xx7tg47',
    priceNaira: 6_500,
    wave: 2,
    hot: false,
    promise: 'Build fast, accessible, responsive websites and web apps from HTML to deployment.',
  },
  {
    slug: 'data-engineering-sql',
    selarUrl: 'https://selar.co/74j9a1dvf5',
    priceNaira: 6_500,
    wave: 2,
    hot: false,
    promise: 'Design databases and reliable data pipelines with SQL, modelling and the modern data stack.',
  },
  {
    slug: 'cloud-devops',
    selarUrl: 'https://selar.co/5t41y06736',
    priceNaira: 6_500,
    wave: 2,
    hot: false,
    promise: 'Ship and run software with Linux, containers, CI/CD and cloud reliability practices.',
  },
  {
    slug: 'digital-marketing-growth',
    selarUrl: 'https://selar.co/899e5099f5',
    priceNaira: 2_500,
    wave: 2,
    hot: false,
    promise: 'Grow a business online with strategy, SEO, analytics, paid ads and growth experiments.',
  },
];

export const RECEIVE_ITEMS = [
  'The full course guide as a printable PDF (read on any device, offline)',
  'Every lesson: learning objectives, core concepts, worked examples, common mistakes and key terms',
  'Hands-on labs and a project for each module, plus the program capstone brief',
  'Resources for every lesson: official documentation, standards and further reading',
  'A checklist of the skills you will practise, to track your progress',
];
