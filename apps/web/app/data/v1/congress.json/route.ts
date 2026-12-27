import { readCongressFile } from '@civic-ledger/core';
import { errorResponse, toCapabilityError } from '@/server/api/http';
import { requestIdFrom } from '@/server/api/request-id';
import { webContext } from '@/server/db';

export const dynamic = 'force-dynamic';
let current: Promise<string> | undefined;
let expires = 0;
export async function GET(request: Request) {
  try {
    const ctx = await webContext();
    if (!current || Date.now() >= expires) {
      expires = Number.POSITIVE_INFINITY;
      current = readCongressFile(ctx)
        .then((data) => {
          expires = Date.now() + 300_000;
          return JSON.stringify(data);
        })
        .catch((error) => {
          current = undefined;
          throw error;
        });
    }
    return new Response(await current, {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
    });
  } catch (error) {
    return errorResponse(toCapabilityError(error), requestIdFrom(request.headers));
  }
}
