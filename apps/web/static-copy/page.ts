/** Every saved page that asks for an address or offers a link to share: Home, states, districts. */
import { mountFinder } from '@/lib/finder/mount';
import { mountShare } from '@/lib/share';

for (const form of document.querySelectorAll<HTMLFormElement>('form[data-finder]'))
  mountFinder(form);
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-share]'))
  mountShare(button);
