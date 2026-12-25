import type { CapabilityOutput } from '@civic-ledger/core';
import { isAmendmentPurpose } from '@civic-ledger/core/search';

type Item = CapabilityOutput<'votes.list'>['items'][number];

/** What a roll call was on: the bill, else the source's own words, else only the question put. */
export function voteTitle(vote: Pick<Item, 'bill' | 'description' | 'rollcall'>): string {
  return vote.bill?.title ?? vote.description ?? vote.rollcall.question;
}

/** What a Senate amendment or motion would do, when the vote was not on the bill itself. */
export function votePurpose(vote: Pick<Item, 'bill' | 'description' | 'rollcall'>): string | null {
  const { bill, description, rollcall } = vote;
  if (!bill || !description || description === bill.title) return null;
  return isAmendmentPurpose(rollcall.chamber, description) ? description : null;
}
