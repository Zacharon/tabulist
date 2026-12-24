/** The machine-readable guides to the static copy's endpoints. */
import { DATA_FILES } from '../../apps/web/src/lib/data-files';
import type { Operation } from '../../apps/web/static-copy/connector/catalog';

interface Property {
  description?: string;
}

export function openApi(operations: Operation[], site: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Tabulist public API',
      version: '1',
      description: `Read-only JSON over a dated snapshot of public records. No key. Money fields ending in Cents are integer US cents, shares are fractions from 0 to 1, and null means no data. Unknown parameters are rejected. For bulk reading, download the files under ${site}/data/v1/ instead: they have no request limit.`,
    },
    servers: [{ url: site }],
    paths: Object.fromEntries(
      operations.map(({ name, tool, title, description, input }) => [
        `/api/v1/${name}`,
        {
          get: {
            operationId: tool,
            summary: title,
            description,
            parameters: Object.entries((input.properties ?? {}) as Record<string, Property>).map(
              ([key, { description: about, ...schema }]) => ({
                name: key,
                in: 'query',
                required: input.required?.includes(key) ?? false,
                ...(about ? { description: about } : {}),
                // Lists of objects have no standard query form; `sort.0.column=state` works too.
                ...(['filters', 'sort'].includes(key) &&
                'type' in schema &&
                schema.type !== 'string'
                  ? {
                      description:
                        `${about ?? ''} Use dotted keys, for example ${key === 'sort' ? 'sort.0.column=pacShare&sort.0.direction=desc' : 'filters.state=WA'}.`.trim(),
                    }
                  : {}),
                schema,
              }),
            ),
            responses: {
              '200': {
                description: 'The records',
                content: { 'application/json': { schema: { type: 'object' } } },
              },
              ...Object.fromEntries(
                [
                  ['400', 'The input is not valid; `issues` says why'],
                  ['404', 'No such record or operation'],
                ].map(([status, about]) => [
                  status,
                  {
                    description: about,
                    content: {
                      'application/json': { schema: { $ref: '#/components/schemas/Error' } },
                    },
                  },
                ]),
              ),
            },
          },
        },
      ]),
    ),
    components: {
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                issues: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { path: { type: 'string' }, message: { type: 'string' } },
                  },
                },
              },
              required: ['code', 'message'],
            },
          },
          required: ['error'],
        },
      },
    },
  };
}

/**
 * https://llmstxt.org: a short Markdown guide for assistants that read the site. With the API
 * closed (`operations` null) it leads to the files, which cost no request quota.
 */
export function llmsText(operations: Operation[] | null, site: string): string {
  const file = (path: string) => `${site}/data/v1/${path}`;
  return `# Tabulist

> Public records on U.S. officeholders: campaign money, roll-call votes, third-party scores, races, and state and local officials. Non-partisan, read-only and free. Every figure names its source.

The records are a dated snapshot, not a live feed: ${file('sources.json')} says when each source was loaded. Members of Congress, money and votes cover the current Congress and the one before it. null means no data on file, never zero. Money in fields ending in Cents is integer US cents, and shares run from 0 to 1. Scores belong to the publisher named beside them. Tabulist does not call a member good, bad, loyal or extreme; please keep to the figures. Link to the page you used.
${
  operations
    ? `
## Connect

- [MCP server](${site}/mcp): Streamable HTTP, no sign-in. [Setup steps](${site}/connect)
- [A2A agent card](${site}/.well-known/agent-card.json)
- [OpenAPI](${site}/api/v1/openapi.json): GET ${site}/api/v1/<operation>

## Operations

${operations.map((o) => `- ${o.name}: ${o.description}`).join('\n')}
`
    : ''
}
## Files

Plain GET, no key and no request limit. Any web page may read them too.

${DATA_FILES.map(({ path, about, example }) => `- [${path}](${file(example ?? path)}): ${about}`).join('\n')}

## How to answer common questions

- Find a member: search members.json for the name or the state and district, then use its slug.
- One member's money, votes, phone number or scores: open people/<slug>.json.
- How a member voted on a bill: find the line of votes.txt that names it. The letter at the same place in \`positions\` is their vote, counting both from 0.
- Who is running for a seat: open races/<seat>.json. FEC registration does not mean a person is on the ballot.
- Rank or compare members: use members.csv.

## Pages

Member and race pages name their own data file in a link with rel="alternate".

- [Find who represents an address](${site}/)
- ${site}/people/<slug>, ${site}/state/<two letters>, ${site}/district/<state>-<number>
- [Explore members](${site}/explore)
- [Races](${site}/races)
- [State and local](${site}/directory)
- [Methodology](${site}/methodology)
- [Sources](${site}/sources)
`;
}
