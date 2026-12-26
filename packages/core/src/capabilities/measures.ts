import { type Db, rollcall } from '@civic-ledger/db';
import { desc } from 'drizzle-orm';
import { z } from 'zod';
import { defineCapability } from '../capability';
import {
  BillRefSchema,
  CongressSchema,
  PageSchema,
  PaginationInput,
  PolicyAreaRefSchema,
  ProvenanceSchema,
  RollcallRefSchema,
} from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import { isAmendmentPurpose, measureText, measureWords } from '../search/measures';
import { officialRollcallUrl } from './states';
import { billsFor } from './votes';

export const VotesSearchInput = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Words from a title, a policy area or a nominee\'s name, or a number ("HR 1")'),
  congress: CongressSchema.optional(),
  ...PaginationInput,
});

const MeasureSchema = z.object({
  title: z.string().describe("The bill's title, else the source's description of the vote"),
  otherTitles: z
    .array(z.string())
    .describe('Other titles the source gives it, often the everyday one'),
  congress: CongressSchema,
  bill: BillRefSchema.nullable(),
  policyArea: PolicyAreaRefSchema.nullable(),
  rollcalls: z.int().min(1).describe('Roll calls on it, including amendments and procedure'),
  latest: z.object({
    rollcall: RollcallRefSchema.extend({ provenance: ProvenanceSchema }),
    sourceTally: z.object({ yea: z.int(), nay: z.int() }),
    officialUrl: z.url().nullable(),
  }),
});
type Measure = z.infer<typeof MeasureSchema>;

export const VotesSearchOutput = z.object({ items: z.array(MeasureSchema), ...PageSchema });

export const votesSearch = defineCapability({
  name: 'votes.search',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary:
    'Find the bills, resolutions and nominees Congress has held roll calls on, by words or bill number. Bills and resolutions first, then nominees, each by latest vote.',
  input: VotesSearchInput,
  output: VotesSearchOutput,
  async handler({ db }, { q, congress, limit, offset }) {
    const words = q === undefined ? [] : measureWords(q);
    // "?" has no word to look for, which is not the same as asking for every measure.
    if (q !== undefined && words.length === 0) return { items: [], total: 0, limit, offset };
    const found = (await measures(db)).filter((measure) => {
      if (congress !== undefined && measure.congress !== congress) return false;
      const text = words.length > 0 ? measureText(measure) : '';
      return words.every((spellings) => spellings.some((word) => text.includes(word)));
    });
    return { items: found.slice(offset, offset + limit), total: found.length, limit, offset };
  },
});

/** Every measure with a roll call. A vote to adjourn, or on an amendment to no bill we know, is on none. */
async function measures(db: Db): Promise<Measure[]> {
  const rows = await db
    .select({
      id: rollcall.id,
      congress: rollcall.congress,
      chamber: rollcall.chamber,
      number: rollcall.number,
      session: rollcall.session,
      clerkNumber: rollcall.clerkNumber,
      voteDate: rollcall.voteDate,
      question: rollcall.question,
      result: rollcall.result,
      description: rollcall.description,
      yea: rollcall.yeaCount,
      nay: rollcall.nayCount,
      ...provenanceFields(rollcall),
    })
    .from(rollcall)
    .orderBy(desc(rollcall.voteDate), desc(rollcall.number), desc(rollcall.id));
  const bills = await billsFor(
    db,
    rows.map((row) => row.id),
  );
  const found = new Map<string, Measure>();
  for (const { id, description, yea, nay, ...row } of rows) {
    const { bill = null, policyArea = null } = bills.get(id) ?? {};
    const name = description && !isAmendmentPurpose(row.chamber, description) ? description : null;
    const title = bill?.title ?? name;
    if (!title) continue;
    const key = bill
      ? `${bill.congress} ${bill.billType} ${bill.number}`
      : `${row.congress} ${title}`;
    let measure = found.get(key);
    if (!measure) {
      const latest = withProvenance(row);
      measure = {
        title,
        otherTitles: [],
        congress: row.congress,
        bill,
        policyArea,
        rollcalls: 0,
        latest: {
          rollcall: latest,
          sourceTally: { yea, nay },
          officialUrl: officialRollcallUrl(latest),
        },
      };
      found.set(key, measure);
    }
    measure.rollcalls++;
    if (name && name !== title && !measure.otherTitles.includes(name))
      measure.otherTitles.push(name);
  }
  // One vote can cover a hundred nominees, whose list of posts would match almost any word.
  const all = [...found.values()];
  return [...all.filter((m) => m.bill), ...all.filter((m) => !m.bill)];
}
