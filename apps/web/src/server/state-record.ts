import 'server-only';
import { type CapabilityOutput, congressOfDate } from '@civic-ledger/core';
import { read, readOrNotFound } from './capabilities';

export type StateRecord = CapabilityOutput<'states.get'>;
export type SharedVotes = CapabilityOutput<'votes.shared'>;

/** One state's members and, where two senators serve, every vote both of them cast. */
export async function stateRecord(state: string) {
  const record = await readOrNotFound('states.get', { state });
  const [a, b, third] = record.senators;
  const shared =
    a && b && !third
      ? await read('votes.shared', { a: a.slug, b: b.slug, chamber: 'senate' })
      : null;
  return { record, shared };
}

/** The Congress whose district lines the address box must ask for. */
export const finderCongress = (asOf: string) => congressOfDate(asOf);
