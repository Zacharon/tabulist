import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CapabilityError, dispatch } from '@civic-ledger/core';
import { ImageResponse } from 'next/og';
import { formatDate, partyAbbreviation } from '../../../../src/lib/format';
import { SITE_URL } from '../../../../src/lib/site';
import { outOfVotes, possessive } from '../../../../src/lib/state-finding';
import { STATE_NAMES } from '../../../../src/lib/states';
import { markField } from '../../../../src/lib/vote-marks';
import { errorResponse, toCapabilityError } from '../../../../src/server/api/http';
import { requestIdFrom } from '../../../../src/server/api/request-id';
import { webContext } from '../../../../src/server/db';

export const dynamic = 'force-dynamic';

const font = (path: string) => readFile(join(process.cwd(), 'node_modules/@fontsource', path));
const loadFonts = async () => [
  {
    name: 'Newsreader',
    data: await font('newsreader/files/newsreader-latin-500-normal.woff'),
    weight: 500 as const,
  },
  {
    name: 'Newsreader',
    data: await font('newsreader/files/newsreader-latin-600-normal.woff'),
    weight: 600 as const,
  },
  {
    name: 'Instrument Sans',
    data: await font('instrument-sans/files/instrument-sans-latin-500-normal.woff'),
    weight: 500 as const,
  },
];

const INK = '#102850';
const INK_2 = '#354a66';
const ACCENT = '#124b9a';

/** A state's finding as a 1200 by 630 picture: the sentence, every vote as a mark, the source. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    if (!/^[a-z]{2}$/.test(code)) throw new CapabilityError('not_found', 'No such state');
    const ctx = await webContext();
    const state = code.toUpperCase();
    const { senators } = await dispatch('states.get', { state }, ctx);
    const [a, b, third] = senators;
    const shared =
      a && b && !third
        ? await dispatch('votes.shared', { a: a.slug, b: b.slug, chamber: 'senate' }, ctx)
        : null;
    if (!a || !b || !shared?.sharedVotes)
      throw new CapabilityError('not_found', 'No shared votes on file');
    const field = markField(
      shared.votes.map((v) => v.same),
      75,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${field.width} ${field.height}"><path fill="#9fb0c6" d="${field.split}"/><path fill="${ACCENT}" d="${field.same}"/></svg>`;
    const width = 1080;
    const named = [a, b]
      .map((p) => [p.fullName, partyAbbreviation(p.party)])
      .map(([name, party]) => (party ? `${name} (${party})` : name));
    const from = formatDate(shared.votes[0]?.rollcall.voteDate ?? null);
    const to = formatDate(shared.votes.at(-1)?.rollcall.voteDate ?? null);
    return new ImageResponse(
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          background: '#fff',
          borderTop: '10px solid #ba233b',
          color: INK,
          padding: '38px 60px 34px',
          fontFamily: 'Instrument Sans',
          fontSize: 26,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            fontFamily: 'Newsreader',
            fontWeight: 500,
            fontSize: 74,
            lineHeight: 1.04,
            letterSpacing: '-0.025em',
          }}
        >
          {`${possessive(STATE_NAMES[state] ?? state)} two senators voted the same way on`
            .split(' ')
            .map((word, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sentence, drawn once
              <span key={`${i}-${word}`} style={{ marginRight: 18 }}>
                {word}
              </span>
            ))}
          <span style={{ color: ACCENT, fontWeight: 600 }}>
            {`${outOfVotes(shared.agreed, shared.sharedVotes)}.`}
          </span>
        </div>
        <div style={{ display: 'flex', marginTop: 24, color: INK_2 }}>{named.join(' and ')}</div>
        <div style={{ display: 'flex', flexGrow: 1, alignItems: 'center' }}>
          {/* biome-ignore lint/performance/noImgElement: drawn by next/og, not a browser */}
          <img
            alt=""
            width={width}
            height={(width * field.height) / field.width}
            src={`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`}
          />
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            color: INK_2,
            fontSize: 22,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span>{`Blue square: same way. Dot: different ways. ${from} to ${to}.`}</span>
            <span style={{ color: INK, fontSize: 26, marginTop: 6 }}>
              {`Check every vote: ${new URL(SITE_URL).host}/state/${code}`}
            </span>
          </div>
          <span style={{ fontFamily: 'Newsreader', fontWeight: 600, fontSize: 42, color: INK }}>
            Tabulist
          </span>
        </div>
      </div>,
      {
        width: 1200,
        height: 630,
        fonts: await loadFonts(),
        headers: { 'cache-control': 'public, max-age=3600' },
      },
    );
  } catch (error) {
    return errorResponse(toCapabilityError(error), requestIdFrom(request.headers));
  }
}
