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
  /** 1-2: original 10 guides; 3: vendor-aligned launch wave (hot); 4: vendor-aligned second wave. */
  wave: number;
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
  /* ---- 2026 vendor-aligned wave (Cisco, Microsoft, NVIDIA, IBM academies) ---- */
  {
    slug: 'microsoft-solutions-architect',
    selarUrl: 'https://selar.co/dm90995175',
    priceNaira: 12_500,
    wave: 3,
    hot: true,
    promise:
      'Design secure, resilient and cost-aware cloud platforms with the Azure Well-Architected Framework.',
  },
  {
    slug: 'nvidia-llm-agents-production',
    selarUrl: 'https://selar.co/95991v9129',
    priceNaira: 12_500,
    wave: 3,
    hot: true,
    promise:
      'Ship reliable generative AI and agentic systems: fine-tuning, RAG, evaluation, deployment and safety.',
  },
  {
    slug: 'cisco-ccna-networking',
    selarUrl: 'https://selar.co/1u3b919110',
    priceNaira: 9_900,
    wave: 3,
    hot: true,
    promise:
      'Master routing, switching, security and automation with hands-on labs that mirror the CCNA domains.',
  },
  {
    slug: 'microsoft-azure-fundamentals',
    selarUrl: 'https://selar.co/m747725t70',
    priceNaira: 6_500,
    wave: 3,
    hot: true,
    promise: 'Learn cloud, data and security fundamentals through Azure scenarios, governance and identity.',
  },
  {
    slug: 'nvidia-ai-accelerated-computing',
    selarUrl: 'https://selar.co/9541995zez',
    priceNaira: 5_900,
    wave: 3,
    hot: true,
    promise: 'Learn accelerated computing, deep learning and LLM applications using free cloud GPUs.',
  },
  {
    slug: 'cisco-ccnp-cybersecurity',
    selarUrl: 'https://selar.co/1507nkf757',
    priceNaira: 11_900,
    wave: 4,
    hot: false,
    promise:
      'Detect, hunt and respond to threats: threat modelling, forensics, incident response and SIEM automation.',
  },
  {
    slug: 'ibm-watsonx-ai-architecture',
    selarUrl: 'https://selar.co/1t34057u09',
    priceNaira: 9_500,
    wave: 4,
    hot: false,
    promise:
      'Build enterprise data-science and generative AI solutions: scoping, evaluation, RAG and fine-tuning.',
  },
  {
    slug: 'microsoft-azure-administrator',
    selarUrl: 'https://selar.co/609678419u',
    priceNaira: 8_900,
    wave: 4,
    hot: false,
    promise:
      'Run Azure day to day: identity, storage, compute, networking, backup and monitoring, with least-privilege by design.',
  },
  {
    slug: 'nvidia-ai-infrastructure-operations',
    selarUrl: 'https://selar.co/1b07691n57',
    priceNaira: 8_900,
    wave: 4,
    hot: false,
    promise:
      'Understand and operate AI data-centre infrastructure: GPUs, clusters, scheduling, networking and runbooks.',
  },
  {
    slug: 'ibm-data-science-foundations',
    selarUrl: 'https://selar.co/c0557q110k',
    priceNaira: 6_500,
    wave: 4,
    hot: false,
    promise:
      'Go from spreadsheet to data scientist: Python, pandas, SQL, visualisation and a portfolio capstone.',
  },
  {
    slug: 'cisco-ccst-networking',
    selarUrl: 'https://selar.co/6577110401',
    priceNaira: 4_900,
    wave: 4,
    hot: false,
    promise:
      'Learn networking from zero: models, addressing, devices, troubleshooting and security with Packet Tracer.',
  },
  {
    slug: 'ibm-ai-literacy',
    selarUrl: 'https://selar.co/7316913lci',
    priceNaira: 2_500,
    wave: 4,
    hot: false,
    promise:
      'Use AI responsibly at work: literacy, prompting, chatbots and an AI risk register for your organisation.',
  },
];

export const RECEIVE_ITEMS = [
  'The full course guide as a printable PDF (read on any device, offline)',
  'Every lesson: learning objectives, core concepts, worked examples, common mistakes and key terms',
  'Hands-on labs and a project for each module, plus the program capstone brief',
  'Resources for every lesson: official documentation, standards and further reading',
  'A checklist of the skills you will practise, to track your progress',
];
