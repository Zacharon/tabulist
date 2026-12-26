import { person, rollcall, votePosition } from '@civic-ledger/db';
import { eq } from 'drizzle-orm';
import type { CapabilityContext } from './capability';
import { congressOfDate } from './congress';
import { type CapabilityOutput, dispatch } from './dispatch';
import { POSITION_CODES } from './position-codes';

type Rows = CapabilityOutput<'explore.table'>['rows'];
type Items = CapabilityOutput<'votes.list'>['items'];

// Use the full Voteview identity. Clerk numbers repeat between sessions.
export async function positionMatrix(ctx: CapabilityContext, items: Items) {
  const keyOf = (r: { congress: number; chamber: string; number: number }) =>
    [r.congress, r.chamber, r.number].join(' ');
  const lineOf = new Map(items.map((item, line) => [keyOf(item.rollcall), line]));
  if (lineOf.size !== items.length) throw new Error('Duplicate roll call in vote pages');
  const positions = new Map<string, string[]>();
  const recorded = await ctx.db
    .select({
      slug: person.slug,
      rollcallId: votePosition.rollcallId,
      congress: rollcall.congress,
      chamber: rollcall.chamber,
      number: rollcall.number,
      position: votePosition.position,
    })
    .from(votePosition)
    .innerJoin(person, eq(person.id, votePosition.personId))
    .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId));
  const noPositions = () => Array<string>(items.length).fill('-');
  for (const row of recorded) {
    const line = lineOf.get(keyOf(row));
    if (line === undefined) throw new Error(`Roll call ${keyOf(row)} is not in votes.list`);
    const own = positions.get(row.slug) ?? noPositions();
    own[line] = POSITION_CODES[row.position];
    positions.set(row.slug, own);
  }

  return { recorded, positions, noPositions };
}

// Publish the votes and columns together. Separate cached downloads could silently assign
// yesterday's positions to different roll calls after a new vote is added at the front.
export function congressFile(
  items: Items,
  rows: Rows,
  positions: Map<string, string[]>,
  asOf: string,
) {
  const votes = items.map(({ position: _none, ...item }, line) => ({ ...item, line }));
  const members = rows.flatMap(({ slug, fullName: name, state, chamber, district, isCurrent }) => {
    if (!isCurrent || !state || !chamber) return [];
    const codes = positions.get(slug)?.join('') ?? '-'.repeat(items.length);
    if (codes.length !== items.length) throw new Error('Incomplete vote column');
    return [{ slug, name, state, chamber, district, positions: codes }];
  });
  return { votes, members, congress: congressOfDate(asOf), asOf };
}

export type CongressFile = ReturnType<typeof congressFile>;

// The static export already has these reads. The database-backed site builds the same file on demand.
export function readCongressFile(ctx: CapabilityContext) {
  return ctx.db.transaction((tx) => readRosterAndVotes({ ...ctx, db: tx }), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });
}

async function readRosterAndVotes(ctx: CapabilityContext) {
  const rows: Rows = [];
  const items: Items = [];
  for (;;) {
    const page = await dispatch(
      'explore.table',
      {
        filters: { scope: 'current' },
        sort: [{ column: 'sortName' }],
        limit: 100,
        offset: rows.length,
      },
      ctx,
    );
    rows.push(...page.rows);
    if (rows.length >= page.total || !page.rows.length) break;
  }
  for (;;) {
    const page = await dispatch('votes.list', { limit: 100, offset: items.length }, ctx);
    items.push(...page.items);
    if (items.length >= page.total || !page.items.length) break;
  }
  const { asOf } = await dispatch('chamber.composition', {}, ctx);
  return congressFile(items, rows, (await positionMatrix(ctx, items)).positions, asOf);
}
