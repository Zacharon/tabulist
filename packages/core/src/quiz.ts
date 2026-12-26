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

/**
 * Input order is votes.list order, newest first. Use each measure once per chamber.
 * A cap of five per chamber gets priority, then spare slots go to the newest remaining
 * records. Neither party nor the direction of a vote affects the choice.
 */
export function quizQuestions<T extends Question>(votes: T[], members: Participant[]): T[] {
  const used = new Set<string>();
  const counts = { house: 0, senate: 0 };
  const candidates: T[] = [];
  for (const vote of votes) {
    const chamber = vote.rollcall.chamber;
    if (counts[chamber] >= 10) continue;
    const key = subjectKey(vote);
    if (!key || used.has(key)) continue;
    if (!members.some((m) => quizPosition(m, vote) !== null)) continue;
    used.add(key);
    counts[chamber]++;
    candidates.push(vote);
  }
  const slots = { house: Math.max(5, 10 - counts.senate), senate: Math.max(5, 10 - counts.house) };
  return candidates.filter(({ rollcall }) => slots[rollcall.chamber]-- > 0);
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
