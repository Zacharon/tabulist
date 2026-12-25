import { dispatch } from '@civic-ledger/core';
import { type Member, namesFile } from '../../src/lib/finder/names';
import { errorResponse, toCapabilityError } from '../../src/server/api/http';
import { requestIdFrom } from '../../src/server/api/request-id';
import { webContext } from '../../src/server/db';

export const dynamic = 'force-dynamic';

/** Everyone in office, for the address box: it looks a typed name up without sending it. */
export async function GET(request: Request) {
  try {
    const ctx = await webContext();
    const people: Member[] = [];
    for (let total = 1; people.length < total; ) {
      const page = await dispatch(
        'people.search',
        { scope: 'current', limit: 100, offset: people.length },
        ctx,
      );
      if (page.items.length === 0) break;
      people.push(...page.items);
      total = page.total;
    }
    return new Response(namesFile(people), {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, max-age=3600',
      },
    });
  } catch (error) {
    return errorResponse(toCapabilityError(error), requestIdFrom(request.headers));
  }
}
