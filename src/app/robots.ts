import type { MetadataRoute } from 'next';

/** Points crawlers at the sitemap and keeps API, admin and internal design pages out (2026-12-08). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/brand-preview', '/design'] },
    sitemap: 'https://joobi.kr/sitemap.xml',
  };
}
