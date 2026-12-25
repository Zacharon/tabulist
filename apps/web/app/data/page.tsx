import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/json-ld';
import { DATA_FILES } from '@/lib/data-files';
import { STATIC_BUILD } from '@/lib/demo';
import { SITE_URL } from '@/lib/site';

const DESCRIPTION =
  'Download votes, campaign money and contact details for every member of Congress as a spreadsheet or JSON. Free, with no account or key.';

export const metadata: Metadata = { title: 'Download the records', description: DESCRIPTION };

/** Only the static copy saves the files this page lists. */
export default function DataPage() {
  if (!STATIC_BUILD) notFound();
  return (
    <div className="page-frame pt-8 sm:pt-10 [&>*]:max-w-5xl">
      <JsonLd
        data={{
          '@type': 'Dataset',
          name: 'Tabulist: votes, campaign money and contact details of the U.S. Congress',
          description: DESCRIPTION,
          url: `${SITE_URL}/data`,
          isAccessibleForFree: true,
          creator: { '@type': 'Organization', name: 'Tabulist', url: SITE_URL },
          distribution: DATA_FILES.filter((f) => !f.path.includes('<')).map(({ path }) => ({
            '@type': 'DataDownload',
            encodingFormat: path.endsWith('.csv')
              ? 'text/csv'
              : path.endsWith('.txt')
                ? 'application/x-ndjson'
                : 'application/json',
            contentUrl: `${SITE_URL}/data/v1/${path}`,
          })),
        }}
      />
      <header className="max-w-3xl">
        <h1 className="page-title">Download the records</h1>
        <p className="mt-3 text-ink-2">
          Everything behind these pages, free to use, with no account, key or request limit. The
          files are remade whenever the site is updated.
        </p>
        <p className="mt-6">
          <a
            className="btn btn-primary"
            href="/data/v1/members.csv"
            download="tabulist-members.csv"
          >
            Download current members (CSV)
          </a>
        </p>
      </header>

      <section aria-labelledby="files" className="mt-12">
        <h2 id="files" className="section-title">
          Every file
        </h2>
        <dl className="mt-4 border-t border-rule">
          {DATA_FILES.map(({ path, about, example }) => (
            <div
              key={path}
              className="grid gap-x-8 gap-y-1 border-b border-rule py-4 md:grid-cols-[18rem_1fr]"
            >
              <dt className="min-w-0">
                <a className="link font-semibold break-words" href={`/data/v1/${example ?? path}`}>
                  {path}
                </a>
              </dt>
              <dd className="max-w-prose text-ink-2">
                {renderInlineCode(about)}
                {example ? ' The link opens one of them.' : ''}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="reading" className="mt-12">
        <h2 id="reading" className="section-title">
          Reading the numbers
        </h2>
        <ul className="mt-3 max-w-prose list-disc space-y-2 pl-5 text-ink-2">
          <li>An empty cell, or null in JSON, means no data on file. It never means zero.</li>
          <li>Names ending in Cents are whole U.S. cents. Shares and rates run from 0 to 1.</li>
          <li>
            A vote count covers one Congress, and the file says which. The money covers one two-year
            election cycle.
          </li>
          <li>
            Each source keeps its own terms, listed on{' '}
            <Link className="link" href="/sources">
              Sources
            </Link>
            . Please link to the page you used.
          </li>
        </ul>
        <p className="mt-4 max-w-prose text-ink-2">
          Using an AI assistant? Give it{' '}
          <a className="link" href="/llms.txt">
            llms.txt
          </a>
          , a short guide to these files written for it.
        </p>
      </section>
    </div>
  );
}

function renderInlineCode(text: string) {
  const nodes: React.ReactNode[] = [];
  let offset = 0;
  for (const [turn, part] of text.split('`').entries()) {
    if (part) {
      nodes.push(
        turn % 2 ? (
          <code key={offset} className="text-ink">
            {part}
          </code>
        ) : (
          part
        ),
      );
    }
    offset += part.length + 1;
  }
  return nodes;
}
