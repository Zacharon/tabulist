import { useEffect, useRef } from 'react';

/** Whether a click opens another address in this tab: not a new tab, nor a place on this page. */
function leavesBy(event: MouseEvent): boolean {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    return false;
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (!link?.href || (link.target && link.target !== '_self')) return false;
  return link.href.split('#')[0] !== location.href.split('#')[0];
}

/**
 * Calls `drop` when the visitor goes to another address by a link, Back or Forward, or when the
 * form goes away. Text still waiting to be written to the URL would otherwise undo that move.
 * Another choice in the same form is not a move: both changes count.
 */
export function useLeaving(drop: () => void) {
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  useEffect(() => {
    const leave = () => latest.current();
    const click = (event: MouseEvent) => {
      if (leavesBy(event)) leave();
    };
    addEventListener('popstate', leave);
    addEventListener('click', click, true);
    return () => {
      removeEventListener('popstate', leave);
      removeEventListener('click', click, true);
      leave();
    };
  }, []);
}
