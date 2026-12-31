import { CHANGED_VOTES } from '@civic-ledger/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { STATIC_BUILD } from '@/lib/demo';
import { safeHref } from '@/lib/format';
import { ENOUGH_VOTES } from '@/lib/state-finding';
import { read } from '@/server/capabilities';

export const metadata: Metadata = {
  title: 'Methodology',
  description: 'How every figure in the ledger is computed, and what it does not claim.',
};

const SECTIONS = [
  { id: 'principles', title: 'Principles' },
  { id: 'leading-sentences', title: 'The sentence at the top of a page' },
  { id: 'find-by-address', title: 'Find by address' },
  { id: 'plain-language', title: 'Terms explained' },
  { id: 'money', title: 'Money' },
  { id: 'industry-coding', title: 'Industry coding' },
  { id: 'members', title: 'Current and former members' },
  { id: 'votes', title: 'Votes' },
  { id: 'dw-nominate', title: 'DW-NOMINATE' },
  { id: 'scores', title: 'Scorecards' },
  { id: 'promises', title: 'Promises and platforms' },
  { id: 'frameworks', title: 'Frameworks' },
  ...(STATIC_BUILD ? [{ id: 'privacy', title: 'Your privacy' }] : []),
  { id: 'missing-data', title: 'Missing data' },
];

export default async function MethodologyPage() {
  const [explainers, { curated }] = await Promise.all([
    read('explainers.list', {}),
    read('explore.facets', {}),
  ]);
  // The rules for a feature nobody can see yet would only send readers looking for it.
  const hidden = new Set([
    ...(curated.scorecardScores > 0 ? [] : ['scores']),
    ...(curated.promises + curated.platformPositions > 0 ? [] : ['promises']),
    ...(curated.frameworks > 0 || !STATIC_BUILD ? [] : ['frameworks']),
  ]);
  const sections = SECTIONS.filter((s) => !hidden.has(s.id));
  return (
    <div className="page-frame pt-8 sm:pt-10 [&>*]:max-w-5xl">
      <header className="max-w-3xl">
        <h1 className="page-title">Methodology</h1>
        <p className="mt-3 text-ink-2">
          How each number is computed, where it comes from, and what it does not claim.
          {' The same rules apply on this site, in the JSON API and in the MCP tools.'}
        </p>
      </header>

      <details className="disclosure mt-6 border-y border-rule lg:hidden">
        <summary>On this page</summary>
        <ul className="grid gap-x-6 pb-4 text-sm sm:grid-cols-2">
          {sections.map((s) => (
            <li key={s.id} className="border-b border-rule last:border-b-0">
              <a href={`#${s.id}`} className="link flex min-h-11 items-center py-1">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </details>

      <div className="mt-10 grid gap-12 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-6 space-y-1 border-l border-rule text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="-ml-px block border-l border-transparent py-1 pl-3 text-ink-2 hover:border-ink hover:text-ink"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-12">
          <Part id="principles" title="Principles">
            <p>
              Facts come before judgments. The default view shows raw data and several independent
              scores side by side, and no default sort uses an ideological measure. Every score
              names who made it, with the publisher’s own description of its viewpoint, the year,
              the scale and a link to its method. Every fact carries its source, the source’s record
              key, the ingest run that loaded it and when it was retrieved.
            </p>
          </Part>
          <Part id="leading-sentences" title="The sentence at the top of a page">
            <p>
              Each page opens with one count that anyone can repeat. The sentence is a fixed
              template filled from the same records the page lists below it. Nothing is written by
              hand for a member or a state, and no sentence says whether a number is good or bad.
            </p>
            <p>
              Two senators voted the same way when both voted yes or both voted no on the same roll
              call. Votes where either was absent or voted “present” are left out. The count covers
              every kind of roll call, including nominations and procedural votes, so it shows how
              often two senators voted alike, not how alike their views are.
            </p>
            <p>
              The home page leads with the state whose two senators agreed on the smallest share of
              votes, among pairs with at least {ENOUGH_VOTES} votes together. The rule picks the
              state. If the numbers change, the state on the home page changes with them.
            </p>
            <p>
              A member voted against most of their party when they took the opposite side from the
              larger group of their own party, in the same chamber, on that roll call. Party is the
              member’s party on the day of the vote. Ties within the party are left out. An
              independent has no party majority to compare with, and the page says so.
            </p>
          </Part>
          <Part id="find-by-address" title="Find by address">
            <p>
              Your browser sends the address straight to the U.S. Census Bureau’s geocoder, which
              answers with a House district. Tabulist never receives, stores or logs it, and it does
              not appear in the page address. A ZIP code is looked up on your own device, in a
              Census list of ZIP code areas and districts. Those areas are close to, but not the
              same as, the ones the Postal Service delivers to.
            </p>
          </Part>
          <Part id="plain-language" title="Terms explained">
            <p>Definitions used beside the figures, with their sources.</p>
            <div className="mt-5 space-y-6">
              {explainers.items.map((explainer) => (
                <section
                  key={explainer.id}
                  id={`explainer-${explainer.id}`}
                  aria-labelledby={`explainer-${explainer.id}-title`}
                  className="scroll-mt-6 border-t border-rule pt-4"
                >
                  <h3 id={`explainer-${explainer.id}-title`} className="font-semibold text-ink">
                    {explainer.question}
                  </h3>
                  {explainer.answer.map((answer) => (
                    <p key={answer}>{answer}</p>
                  ))}
                  <p className="text-sm">
                    Source:{' '}
                    {safeHref(explainer.source.url) ? (
                      <a
                        className="link"
                        href={safeHref(explainer.source.url) ?? undefined}
                        rel="noreferrer"
                      >
                        {explainer.source.name}
                      </a>
                    ) : (
                      explainer.source.name
                    )}
                    .
                  </p>
                </section>
              ))}
            </div>
          </Part>
          <Part id="money" title="Money">
            <p>
              Totals come from the FEC all-candidates file for the latest loaded election cycle, in
              whole cents. <strong>From PACs</strong> is contributions from PACs and other
              committees divided by total receipts. <strong>Small donors</strong> is unitemized
              individual contributions (donors giving $200 or less in the cycle, whom campaigns are
              not required to name) divided by total receipts, both taken from the FEC candidate
              summary file. That file is refreshed on its own schedule and often covers a shorter
              period than the totals, so the share is labeled with its own end date and never mixed
              with the other file’s amounts. A share is shown only when receipts are positive and
              the part lies between zero and the total; otherwise it reads “No data”. Outside
              spending is independent expenditures reported for or against the candidate in the same
              cycle.
            </p>
          </Part>
          <Part id="industry-coding" title="Industry coding">
            <p>
              Committees that give to campaigns are assigned to one industry by a reviewed, in-house
              map kept in the public repository. A committee without a reviewed assignment stays
              “not coded”; its dollars are never folded into an industry or into “other”. Every
              industry breakdown states its coverage: the share of PAC dollars that are coded.
              Coverage and industry shares are computed on contributions before refunds, so a refund
              can never push them above 100% or below zero; amounts kept after refunds are shown
              beside them, and an industry appears among a member’s top industries only when its net
              amount is positive.
            </p>
          </Part>
          <Part id="members" title="Current and former members">
            <p>
              A <strong>current member</strong> is someone whose latest term of office covers
              today’s date, as recorded by the congress-legislators project (scheduled term ends, or
              the actual date for members who resigned or died). Explore and the home page show
              current members by default; “Include former members” adds everyone on record since
              1789. Search, profiles and Compare work for anyone and label former members with their
              years of service. <strong>Years in office</strong> counts days actually served across
              all terms.
            </p>
          </Part>
          <Part id="votes" title="Votes">
            <p>
              Roll calls and positions come from Voteview. A position is yea, nay, present or not
              voting. <strong>Missed votes</strong> is the share of roll calls marked not voting in
              one Congress. Bills and their policy area come from GovInfo BILLSTATUS, using the
              Congress.gov policy-area list as a neutral topic base. Vote agreement in Compare
              counts only roll calls where both members voted yea or nay, in one Congress.
            </p>
            <p>
              <strong>Votes changed afterwards.</strong> A senator may ask the Senate to change a
              vote when that does not alter the outcome. Voteview lists {CHANGED_VOTES.length} such
              votes as first cast. Tabulist counts them as the Senate records them now, and the page
              of each vote links to the Congressional Record.
            </p>
            <p>
              <strong>Which Congress.</strong> The site holds the Congress in office and the one
              before it. Rates and findings use the latest Congress in which each chamber has held
              100 roll calls, so for the first months of a new Congress they still count the
              finished one, and say so. At 100 roll calls one vote moves a rate by a point at most.
              Someone with no vote in that Congress is shown with the nearest one they voted in, and
              a new member with none reads “No votes yet”, never 0%.
            </p>
            <p>
              <strong>Who has no missed-vote rate.</strong> Anyone with fewer than 100 roll calls,
              and anyone the source lists on under 95% of the roll calls held while they served.{' '}
              <a className="link" href="#explainer-missed-rate">
                Why the Speaker and delegates have none
              </a>
              .
            </p>
          </Part>
          <Part id="dw-nominate" title="DW-NOMINATE">
            <p>
              DW-NOMINATE is an academic scaling method that places members on dimensions using
              roll-call votes alone. On the first dimension, lower values are conventionally read as
              more liberal and higher values as more conservative; the second dimension’s meaning
              varies across eras. It measures voting patterns, not motives, and is one method among
              several. The ledger shows it as a position on a labeled axis, never as a color, and
              never as the default sort.
            </p>
            <p>
              Citation: Lewis, Jeffrey B., Keith Poole, Howard Rosenthal, Adam Boche, Aaron Rudkin,
              and Luke Sonnet. <cite>Voteview: Congressional Roll-Call Votes Database</cite>.
              https://voteview.com/
            </p>
          </Part>
          {hidden.has('scores') ? null : (
            <Part id="scores" title="Scorecards">
              <p>
                Interest-group scorecards appear only after the publisher’s terms of use are
                reviewed and cleared. Until then the publisher is listed with a link and its scores
                are not copied. Scores are shown on the publisher’s own scale with its
                self-described orientation. Sorting by a scorecard uses the score rescaled to 0–1
                within that publisher’s scale; the displayed number is always the original.
              </p>
            </Part>
          )}
          {hidden.has('promises') ? null : (
            <Part id="promises" title="Promises and platforms">
              <p>
                Promises and stated platform positions are curated in the public repository and
                merged only after human review. Each rating is dated, names its rater and links its
                evidence. The kept rate counts only promises whose latest rating is kept, compromise
                or broken; promises in progress, stalled or not yet rated are listed but not
                counted. Platform positions are shown beside votes in the same policy area without a
                consistency score.
              </p>
            </Part>
          )}
          {hidden.has('frameworks') ? null : (
            <Part id="frameworks" title="Frameworks">
              <p>
                A framework is a list of roll calls or bills and the position its author considers
                aligned. Results read “aligned X of Y”: Y counts the framework’s roll calls on which
                the member voted yea or nay; present and not-voting positions are listed but
                excluded from both numbers. A bill rule scores the bill’s final-passage roll calls,
                and each roll call counts once even if several rules reach it. Frameworks are one
                view, never a neutral score;{' '}
                <Link className="link" href="/frameworks">
                  build or inspect one
                </Link>
                .
              </p>
            </Part>
          )}
          {STATIC_BUILD && (
            <Part id="privacy" title="Your privacy">
              <p>
                There are no accounts, ads or tracking cookies here. A street address you type goes
                from your browser to the U.S. Census Bureau and never reaches Tabulist. A ZIP code
                stays on your device.
              </p>
              <p>
                Cloudflare hosts this site and may count page views: which page, how fast it loaded,
                and the country and kind of browser. It sets no cookie and builds no profile of you.
              </p>
            </Part>
          )}
          <Part id="missing-data" title="Missing data">
            <p>
              Missing data is stated, never shown as zero. Tables print “No data” when a source has
              nothing for a member, “Not coded” for uncoded industry money, “Not scored” when a
              publisher has not scored a member, and “Not yet rated” for promises without a verdict.
            </p>
          </Part>
        </div>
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
      <div className="prose-ledger mt-3 text-ink-2">{children}</div>
    </section>
  );
}
