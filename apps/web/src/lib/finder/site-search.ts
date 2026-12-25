import { answerZip, congressOn, isHomeAddress, type Question, readQuestion } from './lookup';
import { type Answer, choose, fetchText, ZIP_FILE } from './mount';
import { placeHref } from './places';

/** `/search` looks this up whatever it reads like: the visitor said it is not an address. */
export const anywayHref = (typed: string) =>
  `/search?${new URLSearchParams({ q: typed.trim(), anyway: '1' })}`;

/** A button, not a link: a link's address can be loaded ahead of the click, and would hold the text. */
function searchAnyway(typed: string, go: (href: string) => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Not an address? Search for it';
  button.addEventListener('click', () => go(anywayHref(typed)));
  return button;
}

/**
 * The masthead's search is an ordinary form that opens `/search?q=…`. This keeps what says where
 * someone lives out of that address: a ZIP code is looked up here, and a street address is sent
 * to the box made for it. The visitor can still say that it is not an address.
 */
export function mountSiteSearch(
  form: HTMLFormElement,
  go = (href: string) => location.assign(href),
) {
  const input = form.querySelector<HTMLInputElement>('input[type=search]');
  const status = form.querySelector<HTMLElement>('[data-search-status]');
  if (!input || !status) return () => {};

  const answer = async (question: Question): Promise<Answer | null> => {
    if (question.kind === 'state') return { kind: 'go', href: placeHref(question.id) };
    if (isHomeAddress(question))
      return {
        kind: 'choices',
        text:
          question.kind === 'help'
            ? question.text
            : 'Street addresses go in the box on the home page, which sends them only to the U.S. Census Bureau.',
        links: [{ href: '/', label: 'Find my members' }],
      };
    if (question.kind !== 'zip') return null;
    const file = await fetchText(ZIP_FILE);
    return file === null ? null : answerZip(file, question.zip, congressOn(new Date()));
  };

  const submit = async (event: Event) => {
    // Kept, because the box can change while a list loads.
    const typed = input.value;
    const question = readQuestion(typed);
    if (question.kind !== 'state' && question.kind !== 'zip' && !isHomeAddress(question)) return;
    event.preventDefault();
    const found = (await answer(question)) ?? {
      kind: 'help' as const,
      text: 'The ZIP code list did not load. Try again in a minute.',
    };
    if (found.kind === 'go') go(found.href);
    else {
      choose(status, found);
      if (isHomeAddress(question)) status.append(searchAnyway(typed, go));
    }
  };
  form.addEventListener('submit', submit);
  form.dataset.ready = '';
  return () => form.removeEventListener('submit', submit);
}
