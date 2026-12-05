/**
 * Single source of truth for SEO metadata.
 *
 * Used by:
 *  - `seo/prerender.ts`  -> static head tags injected into each prerendered HTML file
 *  - `server.ts`          -> per-request head injection for non-prerendered routes
 *  - `scripts/generate-sitemap.ts` -> sitemap.xml
 *
 * Keeping this framework-agnostic (plain data, no React) means it can be imported
 * from the Vite config, the Express server, and build scripts without pulling in
 * the component tree.
 */

import { VOICE_AGENTS, voiceDemoPath } from '../voiceAgents';

export const SITE_URL = 'https://devobi.com';

export interface SeoMeta {
  /** URL path. Must start with '/' and have no trailing slash (except the root). */
  path: string;
  title: string;
  description: string;
  /** Absolute or root-relative image path used for og:image / twitter:image. */
  image?: string;
  /** 'website' for marketing pages, 'article' for long-form content. */
  ogType?: 'website' | 'article';
  /** Hide thin/duplicate utility routes from search engines. */
  noindex?: boolean;
  /** Extra JSON-LD blocks appended to the page's structured data graph. */
  jsonLd?: object[];
  /** sitemap <lastmod> (ISO date, YYYY-MM-DD). */
  lastmod?: string;
  changefreq?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  priority?: number;
}

/**
 * One deep link per voice agent, e.g. /voicedemo/plumber.
 *
 * These are shared in outreach rather than found by searching, so they are
 * prerendered — a hard load must not 404 — but signed noindex so this thin
 * duplicate never competes with /voicedemo itself. Derived from the agent
 * registry, so adding an agent there is all that is needed.
 */
const VOICE_AGENT_ROUTES: SeoMeta[] = VOICE_AGENTS.map((agent) => ({
  path: voiceDemoPath(agent),
  title: `${agent.label} AI Voice Agent Demo | Devobi`,
  description: `Talk to Devobi's ${agent.label} AI voice agent live in your browser. It answers like a real receptionist, qualifies the caller, and books the next step.`,
  image: '/images/og-default.png',
  noindex: true,
}));

/**
 * Routes that should be indexed and appear in sitemap.xml.
 * `noindex: true` routes are intentionally excluded from the sitemap.
 */
export const SEO_ROUTES: SeoMeta[] = [
  {
    path: '/',
    title: 'Devobi — AI Lead Reactivation for Roofers, HVAC, Solar & Plumbing',
    description:
      'Turn dead leads into booked appointments. Devobi wakes up the leads you already paid for — our AI writes personalized follow-ups to old quotes and dormant inquiries and books estimates onto your calendar. No new ad spend.',
    image: '/images/og-default.png',
    priority: 1.0,
    changefreq: 'weekly',
    lastmod: '2026-12-04',
  },
  {
    path: '/plumbers',
    title: 'AI Lead Reactivation for Plumbers | Devobi',
    description:
      'Reactivate old plumbing leads and booked-but-lost jobs. Devobi sends personalized text and email follow-ups to your dormant CRM contacts and books service calls on your calendar automatically.',
    image: '/images/og-default.png',
    priority: 0.9,
    changefreq: 'weekly',
    lastmod: '2026-10-03',
  },
  {
    path: '/plumber-voice-demo',
    title: 'Plumbing AI Voice Agent Demo | Devobi',
    description:
      'Watch Aura answer a plumbing call, qualify the job, and help book the next step. Request a free 14-day pilot for your plumbing business.',
    image: '/images/plumber-hero.jpeg',
    noindex: true,
  },
  {
    path: '/voice',
    title: 'AI Voice Agent for Home Service Businesses | Devobi',
    description:
      'Devobi builds AI voice agents that answer calls, qualify leads, and book appointments 24/7 for service businesses. Give every customer a fast, human-sounding response without adding staff.',
    image: '/images/og-default.png',
    priority: 0.9,
    changefreq: 'weekly',
    lastmod: '2026-10-07',
  },
  {
    path: '/voicedemo',
    title: 'Voice Agent Demo — Try Plumber, Medspa, Market & Kids Assistants | Devobi',
    description:
      'Try Devobi voice agents live. Pick a Plumber, Medspa, African Market, or Kidz Playon assistant and chat with a real Vapi AI voice agent right in your browser.',
    image: '/images/og-default.png',
    priority: 0.7,
    changefreq: 'weekly',
    lastmod: '2026-10-27',
  },
  ...VOICE_AGENT_ROUTES,
  {
    path: '/free-pilot',
    title: 'Free 14-Day Lead Reactivation Pilot | Devobi',
    description:
      'Hand us your 500 coldest leads. Get at least 3 qualified responses in 14 days or pay nothing. No contracts, no setup fees, and you keep every lead we reactivate.',
    image: '/images/og-default.png',
    priority: 0.8,
    changefreq: 'monthly',
    lastmod: '2026-10-03',
  },
  {
    path: '/pricing',
    title: 'Pricing — Free 14-Day Pilot & Reactivate $497/mo | Devobi',
    description:
      'Simple pricing: a free 14-day pilot on 50–500 coldest leads with a 3+ qualified responses guarantee, then Reactivate at $497/mo for up to 1,000 dormant contacts. Aura voice add-on +$397/mo for existing customers. Annual: pay 10 months, get 12.',
    image: '/images/og-default.png',
    priority: 0.9,
    changefreq: 'monthly',
    lastmod: '2026-12-05',
  },
  {
    path: '/privacy',
    title: 'Privacy Policy | Devobi',
    description:
      'How Devobi LLC collects, uses, and protects personal information submitted through this website, including form data, analytics, and SMS consent.',
    image: '/images/og-default.png',
    priority: 0.2,
    changefreq: 'yearly',
    lastmod: '2026-10-03',
  },
];

/**
 * Utility / funnel routes. These are rendered for real users converting through
 * funnels, but they are thin duplicates of the landing page, so we keep them out
 * of the index and out of the sitemap.
 */
export const NOINDEX_ROUTES = [
  '/workflow-audit',
  '/demo-lead-form',
  '/founding',
  '/opt-in',
  '/sendmail',
  '/reactivate',
  '/demovideo',
];

const metaByPath = new Map<string, SeoMeta>(SEO_ROUTES.map(r => [r.path, r]));

export function getSeoForPath(pathname: string): SeoMeta | undefined {
  // Normalise: strip trailing slash (except root) so /privacy/ === /privacy
  const normalised =
    pathname.length > 1 && pathname.endsWith('/') ? pathname.replace(/\/+$/, '') : pathname;
  return metaByPath.get(normalised);
}

export function isNoindexPath(pathname: string): boolean {
  const normalised =
    pathname.length > 1 && pathname.endsWith('/') ? pathname.replace(/\/+$/, '') : pathname;
  return metaByPath.get(normalised)?.noindex === true || NOINDEX_ROUTES.includes(normalised);
}

/** Absolute URL helper — canonical and og:url must always be absolute. */
export function absoluteUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${SITE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

/** Primary routes for llms.txt — ordered by importance. */
export const LLM_ROUTES = SEO_ROUTES.filter(r => r.priority !== undefined && r.priority >= 0.8);