import {
  type Answer,
  answerCensus,
  answerZip,
  censusUrl,
  choiceLabel,
  readQuestion,
  UNREACHABLE,
} from './lookup';
import { placeHref } from './places';

const FRAME = '/address-lookup.html';
const ZIP_FILE = '/zip-districts.txt';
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

async function lookUp(typed: string, congress: number): Promise<Answer> {
  const question = readQuestion(typed);
  if (question.kind === 'help') return question;
  if (question.kind === 'state') return { kind: 'place', id: question.id };
  if (question.kind === 'address') return askCensus(question.address, congress);
  // The whole list is downloaded, so the ZIP code itself is never sent.
  const file = await fetch(ZIP_FILE).then(
    (res) => (res.ok ? res.text() : null),
    () => null,
  );
  if (file === null)
    return { kind: 'help', text: 'The ZIP code list did not load. Try your street address.' };
  return answerZip(file, question.zip, congress);
}

/** Wires up one address box; returns the undo. The markup is `AddressFinder`. */
export function mountFinder(form: HTMLFormElement, go = (href: string) => location.assign(href)) {
  const input = form.querySelector<HTMLInputElement>('input');
  const button = form.querySelector('button');
  const status = form.querySelector<HTMLElement>('[data-finder-status]');
  const congress = Number(form.dataset.congress);
  if (!input || !button || !status) return () => {};
  const label = button.textContent;

  const show = (answer: Answer) => {
    status.replaceChildren();
    if (answer.kind === 'place') return;
    const text = document.createElement('p');
    text.textContent = answer.text;
    status.append(text);
    if (answer.kind === 'choices') {
      const list = document.createElement('ul');
      for (const id of answer.ids) {
        const link = document.createElement('a');
        link.href = placeHref(id);
        link.textContent = choiceLabel(id);
        const item = document.createElement('li');
        item.append(link);
        list.append(item);
      }
      status.append(list);
    }
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  };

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
    if (answer.kind === 'place') {
      // Left in place, the browser could keep the address with the page in its history.
      input.value = '';
      go(placeHref(answer.id));
    } else show(answer);
  };
  form.addEventListener('submit', submit);
  form.dataset.ready = '';
  return () => form.removeEventListener('submit', submit);
}
