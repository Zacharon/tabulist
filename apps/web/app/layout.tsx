import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { type ReactNode, Suspense } from 'react';
import { DemoBanner } from '@/components/demo-banner';
import { NavigationProgress } from '@/components/navigation-progress';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { BUNDLED_DATA } from '@/lib/demo';
import { SITE_URL } from '@/lib/site';
import { instrumentSans, newsreader } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Tabulist', template: '%s · Tabulist' },
  description:
    'Campaign money, roll-call votes, independent scores, promises and platforms for U.S. members of Congress, with every number linked to its source.',
  metadataBase: new URL(SITE_URL),
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
  // Each page's own title and description fill in the rest of its link preview.
  openGraph: {
    siteName: 'Tabulist',
    type: 'website',
    images: [
      {
        url: '/social-card.png',
        width: 1200,
        height: 630,
        alt: 'Tabulist: public records on U.S. officeholders, each linked to its source',
      },
    ],
  },
  twitter: { card: 'summary_large_image' },
  // The demo's invented records must not show up in search results as if they were real; the
  // public snapshot stays unindexed until it has its own domain (D4).
  ...(BUNDLED_DATA !== null ? { robots: { index: false, follow: false } } : {}),
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1628' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${newsreader.variable} ${instrumentSans.variable}`}>
      <body className="flex min-h-dvh flex-col bg-paper font-sans text-ink antialiased">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <DemoBanner />
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <NuqsAdapter>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </main>
          <SiteFooter />
        </NuqsAdapter>
        {/* Vercel Web Analytics: same-origin script, allowed by the existing CSP ('self'). */}
        <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
