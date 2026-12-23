import { type Db, personCard } from '@civic-ledger/db';
import { eq } from 'drizzle-orm';
import { isCurrentMember } from './person-card';

/** Whether this person is in office now, by the same rule as the Explore `current` scope. */
export async function servesNow(db: Db, personId: number): Promise<boolean> {
  const [row] = await db
    .select({ current: isCurrentMember })
    .from(personCard)
    .where(eq(personCard.personId, personId))
    .limit(1);
  return row?.current ?? false;
}
