'use client';
import { useEffect, useId, useRef } from 'react';
import { EXAMPLE } from '@/lib/finder/lookup';
import { mountFinder } from '@/lib/finder/mount';

/**
 * The address box. The field has no name on purpose: a form sent before the script runs would
 * otherwise put someone's address in this site's own URL and logs.
 */
export function AddressFinder({ congress, label }: { congress: number; label: string }) {
  const ref = useRef<HTMLFormElement>(null);
  const id = useId();
  useEffect(() => (ref.current ? mountFinder(ref.current) : undefined), []);
  return (
    <form ref={ref} data-finder data-congress={congress} autoComplete="off" noValidate>
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      <div className="finder-box mt-2">
        <input
          id={id}
          type="text"
          className="field"
          placeholder={EXAMPLE}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          aria-describedby={`${id}-status ${id}-privacy`}
        />
        <button type="submit" className="btn btn-primary">
          Find my members
        </button>
      </div>
      <div
        id={`${id}-status`}
        data-finder-status
        role="status"
        className="finder-status"
        suppressHydrationWarning
      />
      <noscript>
        <p className="finder-status">
          The address box needs JavaScript. You can choose your state instead.
        </p>
      </noscript>
      <p id={`${id}-privacy`} className="mt-3 text-sm text-ink-2">
        Your address goes from your browser straight to the U.S. Census Bureau, which finds the
        district. Tabulist never receives it. A ZIP code or a name stays on your device.
      </p>
    </form>
  );
}
