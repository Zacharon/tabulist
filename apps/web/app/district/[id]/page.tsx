import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Finding } from '@/components/states/finding';
import { Members } from '@/components/states/members';
import { parsePlace, placeName } from '@/lib/finder/places';
import { STATE_NAMES } from '@/lib/states';
import { sourceInfos } from '@/server/sources';
import { stateRecord } from '@/server/state-record';

interface Props {
  params: Promise<{ id: string }>;
}

async function load(params: Props['params']) {
  const { id } = await params;
  const place = parsePlace(id);
  if (!place?.district) notFound();
  const found = await stateRecord(place.state.toUpperCase());
  // A state with one seat has one page, its own.
  if (found.record.atLarge || place.district > found.record.houseSeats) notFound();
  return { ...found, id, district: place.district };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await load(params);
  return {
    title: `${placeName(id)}: your members of Congress`,
    description: `The two senators and the House member for ${placeName(id)}, and how they vote.`,
  };
}

export default async function DistrictPage({ params }: Props) {
  const [{ record, shared, id, district }, sources] = await Promise.all([
    load(params),
    sourceInfos(),
  ]);
  const state = STATE_NAMES[record.state] ?? record.state;
  return (
    <div className="page-frame pt-8 md:pt-12">
      <h1 className="page-title">Your members of Congress</h1>
      <p className="lede mt-2 text-ink-2">{placeName(id)}</p>
      <div className="place-grid place-grid-members mt-8 md:mt-10">
        <section aria-label="Members">
          <Members record={record} district={district} />
          <p className="mt-5 flex flex-wrap gap-x-6 gap-y-1">
            <Link className="link inline-flex min-h-11 items-center" href="/">
              Look up another address
            </Link>
            <Link
              className="link inline-flex min-h-11 items-center"
              href={`/state/${record.state.toLowerCase()}`}
            >
              All of {state}
            </Link>
          </p>
        </section>
        {shared && <Finding record={record} shared={shared} sources={sources} />}
      </div>
    </div>
  );
}
