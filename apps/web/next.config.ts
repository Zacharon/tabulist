import type { NextConfig } from 'next';
import { cdnCacheHeaderRules } from './src/server/cdn-cache';

const isDev = process.env.NODE_ENV === 'development';

/**
 * Strict CSP without nonces. Scripts are limited to same-origin files; Next's inline RSC
 * bootstrap needs 'unsafe-inline' until a per-request nonce is generated in proxy.ts
 * (which now runs for pages too, but does not set one yet; see docs/DECISIONS.md A25).
 * No third-party origin is allowed: no CDN fonts, no remote images. The static copy's export adds
 * Cloudflare's page counter to its own headers and nothing else (scripts/static/head.ts).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ');

/**
 * The address box's frame (public/address-lookup.html) may load one script from elsewhere: the
 * Census geocoder's answer. Nothing else on the site may, and only this site may frame it.
 */
const addressFrameHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'none'",
      "script-src 'unsafe-inline' https://geocoding.geo.census.gov",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
    ].join('; '),
  },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
];

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@civic-ledger/core', '@civic-ledger/db'],
  // Worktrees may share one pnpm store outside the repository (README, "Several worktrees"), and
  // Turbopack follows links there only with this. No deployment sets the variable.
  ...(process.env.PNPM_CONFIG_ENABLE_GLOBAL_VIRTUAL_STORE === 'true' && {
    experimental: { turbopackDetectGlobalVirtualStore: true },
  }),
  // Native/WASM database drivers stay as runtime requires on the server.
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  // The demo or snapshot build's bundled database (scripts/site/bundle.ts); absent in normal builds.
  outputFileTracingIncludes: {
    '/**': ['./bundle-db.tar.gz', './bundle-db.json'],
    '/state/[code]/card.png': ['./node_modules/@fontsource/*/files/*-latin-*-normal.woff'],
  },
  poweredByHeader: false,
  // The repo's AGENTS.md / CLAUDE.md are the agent instructions; don't generate another.
  agentRules: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // After the general rule, so these win. The static copy reads both by position and source.
      { source: '/address-lookup.html', headers: addressFrameHeaders },
      // Bundled-data builds only: let Vercel's CDN reuse full page loads (A102, A103).
      ...cdnCacheHeaderRules(process.env),
    ];
  },
};

export default config;
