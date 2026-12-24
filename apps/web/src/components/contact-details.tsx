import type { CapabilityOutput } from '@civic-ledger/core';
import { safeHref } from '@/lib/format';

type Contact = NonNullable<CapabilityOutput<'people.get'>['contact']>;

const TAP = 'link inline-flex min-h-11 items-center';

/** A member's Washington office: a number to tap, then where to write to them. */
export function ContactDetails({
  contact: { phone, office, contactForm, website },
  name,
  full = false,
}: {
  contact: Contact;
  /** Whose office, so each link makes sense read on its own. */
  name: string;
  /** Adds the room, for the member's own page. */
  full?: boolean;
}) {
  const form = contactForm && safeHref(contactForm);
  const site = website && safeHref(website);
  return (
    <ul className="flex flex-wrap items-center gap-x-5" data-contact>
      {phone && (
        <li>
          <a
            className={`${TAP} num`}
            href={`tel:+1-${phone}`}
            aria-label={`Call ${phone}, ${name}`}
          >
            {phone}
          </a>
        </li>
      )}
      {form && (
        <li>
          <a className={TAP} href={form} rel="noreferrer">
            Write to {name}
          </a>
        </li>
      )}
      {site && (
        <li>
          <a className={TAP} href={site} rel="noreferrer" aria-label={`Official website, ${name}`}>
            Official website
          </a>
        </li>
      )}
      {full && office && <li className="text-ink-2">{office}, Washington</li>}
    </ul>
  );
}
