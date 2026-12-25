import { answerZip, congressOn, isHomeAddress, readQuestion } from './lookup';
import { type Answer, choose, fetchText, ZIP_FILE } from './mount';
import { placeHref } from './places';

/**
 * The masthead's search is an ordinary form that opens `/search?q=…`. This keeps what says where
 * someone lives out of that address: a ZIP code is looked up here, and a street address is sent
 * to the box made for it.
 */
export function mountSiteSearch(
  form: HTMLFormElement,
  go = (href: string) => location.assign(href),
) {
  const input = form.querySelector<HTMLInputElement>('input[type=search]');
  const status = form.querySelector<HTMLElement>('[data-search-status]');
  if (!input || !status) return () => {};

  const answer = async (): Promise<Answer | null> => {
    const question = readQuestion(input.value);
    if (question.kind === 'state') return { kind: 'go', href: placeHref(question.id) };
    if (isHomeAddress(question))
      return {
        kind: 'choices',
        text: 'Street addresses go in the box on the home page, which sends them only to the U.S. Census Bureau.',
        links: [{ href: '/', label: 'Find my members' }],
      };
    if (question.kind !== 'zip') return null;
    const file = await fetchText(ZIP_FILE);
    return file === null ? null : answerZip(file, question.zip, congressOn(new Date()));
  };

  const submit = async (event: Event) => {
    const question = readQuestion(input.value);
    if (question.kind !== 'state' && question.kind !== 'zip' && !isHomeAddress(question)) return;
    event.preventDefault();
    const found = (await answer()) ?? {
      kind: 'help' as const,
      text: 'The ZIP code list did not load. Try again in a minute.',
    };
    if (found.kind === 'go') go(found.href);
    else choose(status, found);
  };
  form.addEventListener('submit', submit);
  form.dataset.ready = '';
  return () => form.removeEventListener('submit', submit);
}
