import { CapabilityError, dispatch } from '@civic-ledger/core';
import { votesCsv } from '../../../../src/lib/votes-csv';
import { errorResponse, toCapabilityError } from '../../../../src/server/api/http';
import { requestIdFrom } from '../../../../src/server/api/request-id';
import { webContext } from '../../../../src/server/db';

export const dynamic = 'force-dynamic';

/** Every vote a state's finding counts, one row each, with the Senate's own link. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const requestId = requestIdFrom(request.headers);
  try {
    if (!/^[a-z]{2}$/.test(code)) throw new CapabilityError('not_found', 'No such state');
    const ctx = await webContext();
    const { senators } = await dispatch('states.get', { state: code.toUpperCase() }, ctx);
    const [a, b, third] = senators;
    if (!a || !b || third) throw new CapabilityError('not_found', 'No pair of senators on file');
    const shared = await dispatch('votes.shared', { a: a.slug, b: b.slug, chamber: 'senate' }, ctx);
    return new Response(votesCsv(shared, [a.sortName, b.sortName]), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="tabulist-${code}.csv"`,
        'cache-control': 'public, max-age=3600',
      },
    });
  } catch (error) {
    return errorResponse(toCapabilityError(error), requestId);
  }
}
