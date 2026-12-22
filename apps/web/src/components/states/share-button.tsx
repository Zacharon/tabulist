'use client';
import { useEffect, useRef } from 'react';
import { mountShare } from '@/lib/share';

/** Hidden until its script runs, because without one it can do nothing. */
export function ShareButton({ path, title }: { path: string; title: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => (ref.current ? mountShare(ref.current) : undefined), []);
  return (
    <button
      ref={ref}
      type="button"
      className="btn btn-primary"
      data-share={path}
      data-share-title={title}
      hidden
      suppressHydrationWarning
    >
      Share this
    </button>
  );
}
