/** Every saved page: the masthead's search, and the address box and share link where there is one. */
import { mountFinder } from '@/lib/finder/mount';
import { mountSiteSearch } from '@/lib/finder/site-search';
import { mountShare } from '@/lib/share';

for (const form of document.querySelectorAll<HTMLFormElement>('form[data-finder]'))
  mountFinder(form);
for (const form of document.querySelectorAll<HTMLFormElement>('form[data-site-search]'))
  mountSiteSearch(form);
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-share]'))
  mountShare(button);
