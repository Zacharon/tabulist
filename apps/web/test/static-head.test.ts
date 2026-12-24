import { describe, expect, it } from 'vitest';
import { llmsText } from '../../../scripts/static/connector-docs';
import {
  allowAnalytics,
  recordOf,
  robotsTxt,
  sitemap,
  withHead,
} from '../../../scripts/static/head';
import nextConfig from '../next.config';

const site = 'https://tabulist.test';
const page = (head = '') => `<html><head><title>x</title>${head}</head><body></body></html>`;

describe('static copy: what search engines read', () => {
  it('gives a listed page one address, its record, and no request to stay out', () => {
    const old =
      '<meta name="robots" content="noindex, nofollow"/><link rel="canonical" href="/old"/>';
    const html = withHead(page(old), {
      path: '/people/a-b1',
      site,
      listed: true,
      record: '/data/v1/people/a-b1.json',
    });
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="${site}/people/a-b1"/>`);
    expect(html).toContain('type="application/json" href="/data/v1/people/a-b1.json"');
    expect(html).not.toContain('robots');
  });

  it('keeps filtered and near-empty pages out, pointing at the full page', () => {
    const html = withHead(page(), { path: '/races', site, listed: false, record: null });
    expect(html).toContain('<meta name="robots" content="noindex, follow"/>');
    expect(html).toContain(`<link rel="canonical" href="${site}/races"/>`);
    expect(html).not.toContain('alternate');
  });

  it('finds the data file behind member and race pages only', () => {
    expect(recordOf('/people/a-b1')).toBe('/data/v1/people/a-b1.json');
    expect(recordOf('/races/2026/ga-10')).toBe('/data/v1/races/ga-10.json');
    expect(['/', '/races', '/state/wa', '/people'].map(recordOf)).toEqual([null, null, null, null]);
  });

  it('writes a sitemap a parser accepts and refuses one Google would cut', () => {
    const xml = sitemap(site, ['/b', '/', '/a&b']);
    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual([
      `${site}/`,
      `${site}/a&amp;b`,
      `${site}/b`,
    ]);
    expect(() =>
      sitemap(
        site,
        Array.from({ length: 50_001 }, (_, i) => `/${i}`),
      ),
    ).toThrow('50,000');
    expect(robotsTxt(site)).toContain(`Sitemap: ${site}/sitemap.xml`);
    expect(robotsTxt(site)).not.toMatch(/^Disallow: \/$/m);
  });

  it("adds only Cloudflare's page counter to the real security policy", async () => {
    const rules = await nextConfig.headers?.();
    const policy = rules?.[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value;
    const out = allowAnalytics(policy as string);
    expect(out).toContain("script-src 'self' https://static.cloudflareinsights.com ");
    expect(out).toContain("connect-src 'self' https://cloudflareinsights.com");
    expect(out.match(/https:/g)).toHaveLength(2);
    expect(() => allowAnalytics("default-src 'none'")).toThrow();
  });

  it('leads an assistant to files, and to the API only when it is open', () => {
    const closed = llmsText(null, site);
    expect(closed).toContain(`${site}/data/v1/members.csv`);
    expect(closed).not.toMatch(/\/mcp|\/a2a|agent-card|api\/v1/);
    expect(llmsText([], site)).toContain(`${site}/mcp`);
  });
});
