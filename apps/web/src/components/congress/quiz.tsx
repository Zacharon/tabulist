'use client';

import { useState } from 'react';
import { FullTitle } from '@/components/full-title';
import { formatDate, rollCallNumber, safeHref, shortTitle } from '@/lib/format';
import { POSITION_LABEL } from '@/lib/labels';
import { voteTitle } from '@/lib/vote-name';
import {
  type Answer,
  quizAgreement,
  quizPosition,
  quizQuestions,
} from '../../../../../packages/core/src/quiz';
import type { Member, Vote } from './types';

type Props = { votes: Vote[]; selected: Member[] };
const ANSWERS = { yea: 'Yea', nay: 'Nay', skip: 'Skip' };

function Question({ vote }: { vote: Vote }) {
  const title = voteTitle(vote);
  const purpose =
    vote.description !== title && vote.description !== vote.rollcall.question
      ? vote.description
      : null;
  const source = safeHref(vote.officialUrl);
  const { rollcall } = vote;
  return (
    <div className="max-w-prose [overflow-wrap:anywhere]">
      <p className="text-sm text-ink-2">
        {rollcall.chamber === 'house' ? 'House' : 'Senate'} · {formatDate(rollcall.voteDate)} ·{' '}
        {source ? (
          <a className="link" href={source} target="_blank" rel="noreferrer">
            Official roll call {rollCallNumber(rollcall)} (new tab)
          </a>
        ) : (
          <span>Roll call {rollCallNumber(rollcall)}</span>
        )}
      </p>
      <p className="mt-1 font-semibold">{shortTitle(title).text}</p>
      <FullTitle title={title} />
      {purpose && <p className="mt-1">{purpose}</p>}
      {title !== rollcall.question && <p className="mt-1">{rollcall.question}</p>}
    </div>
  );
}

function Results({ votes, selected, answers }: Props & { answers: Answer[] }) {
  return (
    <>
      <h3 className="mt-4 font-semibold" aria-live="polite">
        How often your votes matched
      </h3>
      <p className="mt-1 max-w-prose text-sm text-ink-2">
        Tabulist compares your answers with each member’s recorded votes. Only votes where you both
        chose yea or nay count. Each counts once. This sample covers only these roll calls.
      </p>
      <dl className="mt-3 border-t-2 border-ink">
        {selected.map((member) => {
          const score = quizAgreement(votes, answers, member);
          return (
            <div
              key={member.slug}
              className="flex flex-wrap justify-between gap-2 border-b border-rule py-3"
            >
              <dt>{member.name}</dt>
              <dd className="font-semibold tabular-nums">
                {score ? `${score.agreed} of ${score.compared}` : 'No comparable votes'}
              </dd>
            </div>
          );
        })}
      </dl>
      <details className="my-3">
        <summary className="link w-fit cursor-pointer py-2">Check each answer</summary>
        <ol>
          {votes.map((vote, index) => (
            <li key={vote.line} className="border-t border-rule py-3">
              <Question vote={vote} />
              <p className="mt-1">
                You ·{' '}
                {answers[index] === 'skip' ? 'Skipped' : answers[index] === 'yea' ? 'Yea' : 'Nay'}
              </p>
              {selected
                .filter((m) => m.chamber === vote.rollcall.chamber)
                .map((member) => {
                  const position = quizPosition(member, vote);
                  return (
                    <p key={member.slug}>
                      {member.name} · {position ? POSITION_LABEL[position] : 'No record'}
                    </p>
                  );
                })}
              <a
                className="link text-sm"
                href={`/congress#vote-${vote.rollcall.congress}-${vote.rollcall.chamber}-${vote.rollcall.number}`}
                target="_blank"
                rel="noreferrer"
              >
                Full vote record (new tab)
              </a>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}

function Round({ votes, selected }: Props) {
  const [answers, setAnswers] = useState<Answer[]>([]);
  const question = votes[answers.length];
  return (
    <>
      {question ? (
        <div className="mt-4 border-t-2 border-ink pt-3">
          <div aria-live="polite" aria-atomic="true">
            <h3 className="mb-2 font-semibold tabular-nums">
              Vote {answers.length + 1} of {votes.length}
            </h3>
            <Question key={question.line} vote={question} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {(['yea', 'nay', 'skip'] as const).map((answer) => (
              <button
                key={answer}
                type="button"
                className={answer === 'skip' ? 'btn btn-secondary' : 'btn btn-primary'}
                onClick={() => setAnswers([...answers, answer])}
              >
                {ANSWERS[answer]}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Results votes={votes} selected={selected} answers={answers} />
      )}
      {answers.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-5 text-sm">
          <button
            type="button"
            className="link min-h-11"
            onClick={() => setAnswers(answers.slice(0, -1))}
          >
            Previous vote
          </button>
          <button type="button" className="link min-h-11" onClick={() => setAnswers([])}>
            Start over
          </button>
        </div>
      )}
    </>
  );
}

export function Quiz({ votes, selected }: Props) {
  const questions = quizQuestions(votes, selected);
  const round = [
    selected.map((m) => m.slug).join(','),
    questions.map((q) => q.line).join(','),
  ].join(':');
  return (
    <section aria-labelledby="quiz-heading" className="max-w-3xl">
      <h2 id="quiz-heading" className="section-title">
        How would you vote?
      </h2>
      {questions.length ? (
        <>
          <p className="mt-2 max-w-prose text-sm text-ink-2">
            Try up to ten recent votes with a named subject and a record for a selected member. Each
            chamber gets five places when possible. We take the latest vote on each subject per
            chamber. Vote on the motion shown, which can differ from passing the bill. Answers stay
            on this page and reset if you change members.
          </p>
          <Round key={round} votes={questions} selected={selected} />
        </>
      ) : (
        <p className="mt-2 text-ink-2">
          {selected.length
            ? 'No eligible votes are on file for these members. Choose another member to try the quiz.'
            : 'Choose your members to compare your answers with their recorded votes.'}
        </p>
      )}
    </section>
  );
}
