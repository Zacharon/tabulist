import { type CastVote, type Position, type RollcallClaim, scoreVotes } from './frameworks/score';
import { POSITION_CODES } from './position-codes';

type Chamber = 'house' | 'senate';
type Participant = { chamber: Chamber; positions: string };
type Question = {
  line: number;
  rollcall: { chamber: Chamber; congress: number; number: number; question: string };
  bill: { billType: string; number: number; title: string } | null;
  description: string | null;
};

export type Answer = 'yea' | 'nay' | 'skip';
const positions = new Map<string, Position>(
  Object.entries(POSITION_CODES).map(([position, code]) => [code, position as Position]),
);

export function quizPosition(member: Participant, vote: Question) {
  if (member.chamber !== vote.rollcall.chamber) return null;
  return positions.get(member.positions[vote.line] ?? '') ?? null;
}

function subjectKey({ bill, rollcall, description }: Question) {
  const subject = bill ? `${bill.billType}-${bill.number}` : description?.trim();
  if (!subject || !rollcall.question.trim()) return null;
  return `${rollcall.congress}-${rollcall.chamber}-${subject}`;
}

function comparable(member: Participant, vote: Question) {
  const position = quizPosition(member, vote);
  return position === 'yea' || position === 'nay';
}

/** Stable order within equal coverage keeps the newest roll call first. */
function chamberChoices<T extends Question>(votes: T[], members: Participant[]) {
  if (!members.length) return [];
  const choices = votes.flatMap((vote) => {
    const key = subjectKey(vote);
    if (!key) return [];
    const voters = members.filter((member) => comparable(member, vote));
    return voters.length ? [{ vote, key, voters }] : [];
  });
  choices.sort((a, b) => b.voters.length - a.voters.length);

  // If senators never voted together, leave a place for each when subjects permit.
  const selected = new Map<string, T>();
  const covered = new Set<Participant>();
  for (const { vote, key, voters } of choices) {
    if (selected.has(key) || voters.every((m) => covered.has(m))) continue;
    selected.set(key, vote);
    for (const member of voters) covered.add(member);
    if (covered.size === members.length) break;
  }
  for (const { vote, key } of choices) {
    if (selected.size >= 10) break;
    if (!selected.has(key)) selected.set(key, vote);
  }
  return [...selected.values()];
}

/** Retain votes.list order after balancing chambers and filling spare places. */
export function quizQuestions<T extends Question>(votes: T[], members: Participant[]): T[] {
  const house = chamberChoices(
    votes,
    members.filter((m) => m.chamber === 'house'),
  );
  const senate = chamberChoices(
    votes,
    members.filter((m) => m.chamber === 'senate'),
  );
  const chosen = new Set([
    ...house.slice(0, Math.max(5, 10 - senate.length)),
    ...senate.slice(0, Math.max(5, 10 - house.length)),
  ]);
  return votes.filter((vote) => chosen.has(vote));
}

/** Keep the same denominator and unit weights as an unweighted frameworks.evaluate rule set. */
export function quizAgreement(questions: Question[], answers: Answer[], member: Participant) {
  const claims = new Map<number, RollcallClaim>();
  const votes: CastVote[] = [];
  questions.forEach((vote, index) => {
    const position = quizPosition(member, vote);
    const answer = answers[index];
    if (!position || !answer || answer === 'skip') return;
    // The line identifies one roll call within this snapshot, across chambers and Congresses.
    claims.set(vote.line, { ruleIndex: index, alignedPosition: answer, weight: 1 });
    votes.push({ personId: 0, rollcallId: vote.line, position });
  });
  const score = scoreVotes(claims, votes).get(0);
  if (!score?.considered) return null;
  return { agreed: score.aligned, compared: score.considered };
}
