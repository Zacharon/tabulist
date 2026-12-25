import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddressFinder } from '@/components/finder/address-finder';
import { PartyChip } from '@/components/party-chip';
import { PortraitThumb } from '@/components/portrait-thumb';
import { Finding, RecentVotes } from '@/components/states/finding';
import { Members } from '@/components/states/members';
import { DEMO_BUILD } from '@/lib/demo';
import { SITE_URL } from '@/lib/site';
import { outOfVotes, possessive } from '@/lib/state-finding';
import { STATE_NAMES } from '@/lib/states';
import { sourceInfos } from '@/server/sources';
import { finderCongress, stateRecord } from '@/server/state-record';

interface Props {
  params: Promise<{ code: string }>;
}

const load = async (params: Props['params']) => {
  const { code } = await params;
  if (!/^[a-z]{2}$/.test(code)) notFound();
  return stateRecord(code.toUpperCase());
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { record, shared } = await load(params);
  const name = STATE_NAMES[record.state] ?? record.state;
  const code = record.state.toLowerCase();
  const title = `${name} in Congress`;
  if (!shared?.sharedVotes)
    return { title, description: `Who represents ${name} in Congress, and how they vote.` };
  const description = `${possessive(name)} two senators voted the same way on ${outOfVotes(shared.agreed, shared.sharedVotes)}. Check every one.`;
  const card = {
    url: `${SITE_URL}/state/${code}/card.png`,
    width: 1200,
    height: 630,
    alt: description,
  };
  return {
    title,
    description,
    openGraph: { title: description, url: `${SITE_URL}/state/${code}`, images: [card] },
    twitter: { card: 'summary_large_image', title: description, images: [card.url] },
  };
}

export default async function StatePage({ params }: Props) {
  const [{ record, shared }, sources] = await Promise.all([load(params), sourceInfos()]);
  const name = STATE_NAMES[record.state] ?? record.state;
  const code = record.state.toLowerCase();
  const seats = Array.from({ length: record.houseSeats }, (_, i) => i + 1);
  const people = (
    <section aria-labelledby="members">
      <h2 id="members" className="section-title mb-3">
        {record.hasSenators
          ? record.atLarge
            ? 'Members of Congress'
            : 'Senators'
          : 'In the House'}
      </h2>
      <Members record={record} district={null} />
      {record.atLarge && (
        <p className="mt-4 text-ink-2">
          Every address in {name === 'District of Columbia' ? 'the ' : ''}
          {name} {record.senators.length ? 'has the same members' : 'has the same member'}.
        </p>
      )}
    </section>
  );
  return (
    <div className="page-frame pt-8 md:pt-12">
      <h1 className="page-title">{name} in Congress</h1>
      <div className="place-grid mt-8 md:mt-10">
        {shared && <Finding record={record} shared={shared} sources={sources} />}
        {people}
      </div>
      {!record.atLarge && (
        <section aria-labelledby="house" className="mt-16">
          <h2 id="house" className="section-title">
            {name} has {seats.length} House districts. Which is yours?
          </h2>
          {!DEMO_BUILD && (
            <div className="mt-4 max-w-2xl">
              <AddressFinder
                congress={finderCongress(record.asOf)}
                label="Your street address, ZIP code, or a member’s name"
              />
            </div>
          )}
          <ul className="district-list mt-8">
            {seats.map((n) => {
              const member = record.representatives.find((r) => r.district === n);
              return (
                <li key={n}>
                  <Link href={`/district/${code}-${n}`} className="district-link">
                    <PortraitThumb url={member?.portraitUrl ?? null} vacant={!member} />
                    <span className="min-w-0">
                      <span className="block text-sm text-ink-2">District {n}</span>
                      <span className="font-semibold">{member?.fullName ?? 'Vacant'}</span>{' '}
                      {member && <PartyChip party={member.party} />}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {shared && shared.sharedVotes > 0 && (
        <section aria-labelledby="check" className="mt-16">
          <h2 id="check" className="section-title">
            Check it yourself
          </h2>
          <p className="mt-2 max-w-prose text-ink-2">
            Each vote below opens the Senate’s own record. All {shared.votes.length} are in{' '}
            <a className="link" href={`/state/${code}/votes.csv`} download={`tabulist-${code}.csv`}>
              the spreadsheet
            </a>
            , with the same links.
          </p>
          <div className="mt-6">
            <RecentVotes record={record} shared={shared} />
          </div>
        </section>
      )}
    </div>
  );
}
