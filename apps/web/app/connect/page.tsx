import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { STATIC_BUILD } from '@/lib/demo';
import { PUBLIC_API, SITE_URL } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Use Tabulist in your AI app',
  description:
    'Add Tabulist to Claude, ChatGPT or a code editor, call the JSON API, or download the records.',
};

const MCP_URL = `${SITE_URL}/mcp`;
const EDITOR_CONFIG = JSON.stringify(
  { mcpServers: { tabulist: { type: 'http', url: MCP_URL } } },
  null,
  2,
);

/** Only the static copy hosts the endpoints this page describes (static-copy/connector). */
export default function ConnectPage() {
  if (!STATIC_BUILD || !PUBLIC_API) notFound();
  return (
    <div className="page-frame pt-8 sm:pt-10 [&>*]:max-w-5xl">
      <header className="max-w-3xl">
        <h1 className="page-title">Use Tabulist in your AI app</h1>
        <p className="mt-3 text-ink-2">
          Ask Claude, ChatGPT or another assistant about a member’s money, votes or race, and it can
          look the answer up here. It is free and read-only, and needs no account or key.
        </p>
        <p className="mt-5 font-semibold text-ink">Connector address</p>
        <Copyable>{MCP_URL}</Copyable>
      </header>

      <div className="mt-10 space-y-12">
        <Part id="claude" title="Claude">
          <Steps>
            <li>
              Open{' '}
              <a className="link" href="https://claude.ai/customize/connectors" rel="noreferrer">
                Connectors in Claude’s settings
              </a>
              .
            </li>
            <li>Choose Add, then Add custom connector.</li>
            <li>Paste the connector address and continue.</li>
            <li>Choose No sign-in, then Add.</li>
          </Steps>
          <p>
            Free accounts can have one custom connector. On a Team or Enterprise plan, an owner adds
            it for everyone. In Claude Code, run:
          </p>
          <Copyable>{`claude mcp add --transport http tabulist ${MCP_URL}`}</Copyable>
        </Part>

        <Part id="chatgpt" title="ChatGPT">
          <Steps>
            <li>
              On the web, open{' '}
              <a className="link" href="https://chatgpt.com/plugins" rel="noreferrer">
                ChatGPT Plugins
              </a>
              .
            </li>
            <li>Choose the plus button, then Add custom MCP server.</li>
            <li>Name it Tabulist and paste the connector address as the server URL.</li>
            <li>Choose No authentication, read the warning, and create it as a plugin.</li>
            <li>Install the plugin, then type @ in a chat to pick it.</li>
          </Steps>
          <p>A workspace administrator can turn custom servers off.</p>
        </Part>

        <Part id="editors" title="Cursor, VS Code and other MCP apps">
          <p>
            Paste the connector address wherever the app asks for a remote or HTTP server. If it
            uses a settings file, such as .cursor/mcp.json or .mcp.json, add:
          </p>
          <Copyable>{EDITOR_CONFIG}</Copyable>
        </Part>

        <Part id="ask" title="Things to ask">
          <ul className="list-disc space-y-1 pl-5">
            <li>Who gives the most to my representative’s campaign, and from which industries?</li>
            <li>How did both Washington senators vote on health bills this year?</li>
            <li>Who is registered to run for Senate in Georgia, and how much has each raised?</li>
            <li>How often do these two members vote the same way?</li>
          </ul>
          <p>
            Answers come from a dated copy of the records, not a live feed.{' '}
            <Link className="link" href="/sources">
              Sources
            </Link>{' '}
            says when each was loaded. An assistant can still misread a record, so check the page it
            cites.
          </p>
        </Part>

        <Part id="api" title="JSON API">
          <p>
            Each tool is also a web address that returns JSON. Pages in a browser can call it too.
          </p>
          <Copyable>{`${SITE_URL}/api/v1/people.search?q=cantwell`}</Copyable>
          <p>
            The{' '}
            <a className="link" href="/api/v1/openapi.json">
              OpenAPI file
            </a>{' '}
            lists every operation and its inputs.
          </p>
        </Part>

        <Part id="download" title="Download the records">
          <p>
            For more than a few lookups, use the files the API reads. They have no request limit. A
            member’s file is at{' '}
            <code className="text-ink [overflow-wrap:anywhere]">/data/v1/people/</code> followed by
            the end of their page address and .json. A race is at{' '}
            <code className="text-ink [overflow-wrap:anywhere]">/data/v1/races/</code> followed by
            its seat, such as ga-senate.json.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <a className="link" href="/data/v1/members.json">
                Current members, one row each
              </a>
            </li>
            <li>
              <a className="link" href="/data/v1/races.json">
                Races for Congress
              </a>
            </li>
            <li>
              <a className="link" href="/data/v1/votes.txt">
                Roll-call votes, one JSON record per line
              </a>
            </li>
          </ul>
        </Part>

        <Part id="agents" title="Other agents">
          <p>
            Agents that speak A2A can read the{' '}
            <a className="link" href="/.well-known/agent-card.json">
              agent card
            </a>
            . Tools that look for a plain-text guide can use{' '}
            <a className="link" href="/llms.txt">
              llms.txt
            </a>
            .
          </p>
        </Part>
      </div>
    </div>
  );
}

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-6 border-t border-rule pt-5"
    >
      <h2 id={`${id}-title`} className="section-title">
        {title}
      </h2>
      <div className="mt-3 max-w-prose space-y-4 text-ink-2">{children}</div>
    </section>
  );
}

const Steps = ({ children }: { children: ReactNode }) => (
  <ol className="list-decimal space-y-1 pl-5">{children}</ol>
);

/** One tap or click selects all of it, with no script. Long values wrap on a phone. */
const Copyable = ({ children }: { children: string }) => (
  <pre className="mt-2 max-w-full select-all whitespace-pre-wrap border border-rule bg-surface-sunk px-3 py-2 font-mono text-sm text-ink [overflow-wrap:anywhere]">
    {children}
  </pre>
);
