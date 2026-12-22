import Link from 'next/link';
import { SeatChart } from '@/components/charts/seat-chart';
import { AddressFinder } from '@/components/finder/address-finder';
import { SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { Finding } from '@/components/states/finding';
import { StateAgreement } from '@/components/states/state-agreement';
import { DEMO_BUILD } from '@/lib/demo';
import { serializeExplore } from '@/lib/explore-params';
import { formatDate, formatNumber, ordinal } from '@/lib/format';
import { ENOUGH_VOTES, lowestAgreement } from '@/lib/state-finding';
import { read } from '@/server/capabilities';
import { sourceInfos } from '@/server/sources';
import { finderCongress, stateRecord } from '@/server/state-record';

const QUESTIONS = [
  {
    question: 'Who in the House misses the most votes?',
    href: serializeExplore('/explore', {
      chamber: 'house',
      sort: [{ id: 'missed', direction: 'desc' }],
      cols: ['missed', 'eligible', 'tenure'],
    }),
  },
  {
    question: 'Which senators get the largest share of their money from PACs?',
    href: serializeExplore('/explore', {
      chamber: 'senate',
      sort: [{ id: 'pac', direction: 'desc' }],
      cols: ['total', 'pac', 'small', 'industries'],
    }),
  },
  {
    question: 'Who raises the largest share from small donors?',
    href: serializeExplore('/explore', {
      sort: [{ id: 'small', direction: 'desc' }],
      cols: ['total', 'small', 'pac'],
    }),
  },
  { question: 'How do two members compare, vote by vote?', href: '/compare' },
] as const;

export default async function HomePage() {
  const [pairs, composition, sources] = await Promise.all([
    read('states.pairs', {}),
    read('chamber.composition', {}),
    sourceInfos(),
  ]);
  // Which state leads is a rule anyone can apply, not a choice, and the page says the rule.
  const lead = lowestAgreement(pairs.items);
  const leading = lead ? await stateRecord(lead.state) : null;
  const ranked = pairs.items.filter((p) => p.sharedVotes >= ENOUGH_VOTES).length;
  const pairNotes = new SourceNotes('states', sources);
  const pairMark = pairNotes.cite(pairs.provenance);
  const seatNotes = new SourceNotes('seats', sources);
  const seatMark = seatNotes.cite(composition.provenance);

  return (
    <>
      <div className="page-frame home-grid">
        <section aria-labelledby="who" className="home-ask">
          <h1 id="who" className="home-title">
            Who represents you?
          </h1>
          <p className="lede mt-4 text-ink-2">
            Two senators and one House member. See who they are and what they voted for.
          </p>
          {!DEMO_BUILD && (
            <div className="mt-7">
              <AddressFinder
                congress={finderCongress(composition.asOf)}
                label="Your street address, or a ZIP code"
              />
            </div>
          )}
          <p className="mt-2">
            <a className="link inline-flex min-h-11 items-center" href="#states">
              {DEMO_BUILD ? 'Choose a state' : 'Choose your state instead'}
            </a>
          </p>
        </section>
        {leading?.shared && (
          <Finding record={leading.record} shared={leading.shared} sources={sources}>
            <p className="mt-2 text-ink-2">
              No other pair agreed less often, among the {formatNumber(ranked)} states whose
              senators share at least {ENOUGH_VOTES} votes.
            </p>
          </Finding>
        )}
      </div>

      <section aria-labelledby="states" className="page-frame mt-16 md:mt-20">
        <h2 id="states" className="section-title">
          How often do your two senators vote the same way?
        </h2>
        <p className="mt-2 max-w-prose text-ink-2">
          Each square is a state, placed by the share of votes where its two senators agreed
          {pairs.congress ? ` in the ${ordinal(pairs.congress)} Congress` : ''}. Choose yours.
          <SourceMark notes={pairNotes} n={pairMark} />
        </p>
        <StateAgreement pairs={pairs.items} />
        <SourceList notes={pairNotes} />
      </section>

      <section aria-labelledby="more" className="page-frame mt-16 md:mt-20">
        <h2 id="more" className="section-title">
          Ask the whole Congress
        </h2>
        <ul className="mt-4 border-t border-rule">
          {QUESTIONS.map(({ question, href }) => (
            <li key={href} className="border-b border-rule">
              <Link
                href={href}
                className="link-quiet flex min-h-14 items-center py-3 text-lg leading-snug"
              >
                {question}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="seats-title" className="page-frame mt-16 md:mt-20">
        <h2 id="seats-title" className="section-title">
          Who serves now
        </h2>
        <p className="mt-2 max-w-prose text-ink-2">
          One square per voting seat, by party, on {formatDate(composition.asOf)}.
        </p>
        <div className="mt-6">
          <SeatChart composition={composition} notes={seatNotes} mark={seatMark} />
        </div>
        <p className="mt-6 max-w-prose text-sm text-ink-3" data-seat-order>
          Squares run in this order: {composition.partyOrder} The order is alphabetical, not a
          ranking.
        </p>
        <SourceList notes={seatNotes} />
      </section>
    </>
  );
}
