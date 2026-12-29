import {
  type Answer,
  answerCensus,
  answerZip,
  censusUrl,
  congressOn,
  OUTDATED_DISTRICTS,
  readQuestion,
  toPlace,
  UNREACHABLE,
} from './lookup';
import { answerName } from './names';

export type { Answer };

const FRAME = '/address-lookup.html';
export const ZIP_FILE = '/zip-districts-by-prefix.txt';
const NAMES_FILE = '/member-names.txt';
const TIMEOUT_MS = 15_000;

/**
 * Asks the Census geocoder from a sandboxed page of its own. The service allows other sites to
 * call it only by loading its answer as a script, and a script from elsewhere must not run in
 * a page that holds anything: the frame has no access to this one and can only post data back.
 */
function askCensus(address: string, congress: number): Promise<Answer> {
  const url = censusUrl(address, congress);
  if (!url)
    return Promise.resolve({
      kind: 'help',
      text: 'Address lookup is not ready for the new House districts yet. Choose your state below.',
    });
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.referrerPolicy = 'no-referrer';
    frame.hidden = true;
    frame.title = 'Census Bureau address lookup';
    frame.src = FRAME;
    const finish = (answer: Answer) => {
      clearTimeout(timer);
      removeEventListener('message', receive);
      frame.remove();
      resolve(answer);
    };
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow) return;
      const message = event.data as { ready?: true; data?: unknown; failed?: true } | null;
      // The frame's origin is opaque, so it cannot be named; it is ours and just loaded.
      if (message?.ready) frame.contentWindow?.postMessage(url, '*');
      else if (message?.failed) finish(UNREACHABLE);
      else finish(answerCensus(message?.data, congress));
    };
    const timer = setTimeout(() => finish(UNREACHABLE), TIMEOUT_MS);
    addEventListener('message', receive);
    document.body.append(frame);
  });
}

/** A whole file, so what was typed is never part of a request; null when it does not load in time. */
export const fetchText = (path: typeof ZIP_FILE | typeof NAMES_FILE): Promise<string | null> =>
  fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    .then((res) => (res.ok ? res.text() : null))
    .catch(() => null);

async function lookUp(typed: string, congress: number): Promise<Answer> {
  const question = readQuestion(typed);
  if (question.kind === 'help') return question;
  if (question.kind === 'state') return toPlace(question.id);
  if (question.kind === 'name') {
    const names = await fetchText(NAMES_FILE);
    return names === null
      ? { kind: 'help', text: 'The list of members did not load. Try your ZIP code.' }
      : answerName(names, question.name);
  }
  // A saved page (or an open tab) can still name the previous Congress on January 3.
  // Check at submission, before sending an address or using that Congress's ZIP list.
  if (congress !== congressOn(new Date())) return OUTDATED_DISTRICTS;
  if (question.kind === 'address') return askCensus(question.address, congress);
  const file = await fetchText(ZIP_FILE);
  if (file === null)
    return { kind: 'help', text: 'The ZIP code list did not load. Try your street address.' };
  return answerZip(file, question.zip, congress);
}

/** Writes an answer that needs a choice or an explanation under the box it belongs to. */
export function choose(status: HTMLElement, answer: Exclude<Answer, { kind: 'go' }>) {
  const text = document.createElement('p');
  text.textContent = answer.text;
  status.replaceChildren(text);
  if (answer.kind !== 'choices') return;
  const list = document.createElement('ul');
  for (const { href, label } of answer.links) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    const item = document.createElement('li');
    item.append(link);
    list.append(item);
  }
  status.append(list);
}

/** Wires up one address box; returns the undo. The markup is `AddressFinder`. */
export function mountFinder(form: HTMLFormElement, go = (href: string) => location.assign(href)) {
  const input = form.querySelector<HTMLInputElement>('input');
  const button = form.querySelector('button');
  const status = form.querySelector<HTMLElement>('[data-finder-status]');
  const congress = Number(form.dataset.congress);
  if (!input || !button || !status) return () => {};
  const label = button.textContent;

  let busy = false;
  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    input.removeAttribute('aria-invalid');
    status.replaceChildren();
    button.textContent = 'Looking…';
    const answer = await lookUp(input.value, congress);
    busy = false;
    button.textContent = label;
    if (answer.kind === 'go') {
      // Left in place, the browser could keep the address with the page in its history.
      input.value = '';
      go(answer.href);
      return;
    }
    choose(status, answer);
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  };
  form.addEventListener('submit', submit);
  form.dataset.ready = '';
  return () => form.removeEventListener('submit', submit);
}
