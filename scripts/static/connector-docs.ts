/** The machine-readable guides to the static copy's endpoints. */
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

/** https://llmstxt.org: a short Markdown guide for assistants that read the site. */
export function llmsText(operations: Operation[], site: string): string {
  return `# Tabulist

> Public records on U.S. officeholders: campaign money, roll-call votes, third-party scores, races, and state and local officials. Non-partisan, read-only and free. Every figure names its source.

The records are a dated snapshot, not a live feed. ${site}/data/v1/sources.json says when each source was loaded. null means no data on file, never zero. Scores belong to the publisher named beside them. Cite the page you used.

## Connect

- [MCP server](${site}/mcp): Streamable HTTP, no sign-in. [Setup steps](${site}/connect)
- [A2A agent card](${site}/.well-known/agent-card.json)
- [OpenAPI](${site}/api/v1/openapi.json): GET ${site}/api/v1/<operation>

## Operations

${operations.map((o) => `- ${o.name}: ${o.description}`).join('\n')}

## Files, with no request limit

- [Current members](${site}/data/v1/members.json): one row each, with the slug used everywhere else
- ${site}/data/v1/people/<slug>.json: everything on file for one member in office
- [Races for Congress](${site}/data/v1/races.json), and ${site}/data/v1/races/<seat>.json, for example ga-senate
- [Roll-call votes](${site}/data/v1/votes.txt): one JSON record per line, newest first

## Pages

- [Explore members](${site}/explore)
- [Races](${site}/races)
- [State and local](${site}/directory)
- [Methodology](${site}/methodology)
- [Sources](${site}/sources)
`;
}
