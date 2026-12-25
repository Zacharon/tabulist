/**
 * Saved profiles cannot vary by query string, so a comparison carried in `?compare=` is applied
 * here to the compare button. Mirrors the choices in app/people/[slug]/page.tsx. A policy area,
 * an older page of votes, the nominee votes, another Congress or an earlier election cycle loads
 * `profile-sections.tsx`.
 */
(() => {
  const load = () => import('/_static/profile-sections.js');
  const query = new URLSearchParams(location.search);
  // Without its code the page keeps the first view it was saved with.
  if (['area', 'vpage', 'congress', 'nominees', 'cycle'].some((name) => query.has(name)))
    load().catch(() => {});
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link || link.target || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const to = new URL(link.href);
    if (to.origin !== location.origin || to.pathname !== location.pathname) return;
    if (to.search === location.search) return;
    event.preventDefault();
    history.pushState(null, '', to);
    // Filters and page links stay under the pointer; others lead to the section they name.
    const section = to.hash && document.getElementById(to.hash.slice(1));
    if (section && !section.contains(link)) section.scrollIntoView();
    // Loading the code can take a moment the first time; `profile-sections.tsx` clears this.
    if (section) section.setAttribute('aria-busy', 'true');
    load().catch(() => location.reload());
  });
})();

(() => {
  const chosen = new URLSearchParams(location.search).get('compare');
  const link = document.querySelector('[data-compare-action]');
  if (!chosen || !link) return;
  const slug = location.pathname.split('/')[2];
  const ids = [...new Set(chosen.split(','))]
    .filter((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))
    .slice(0, 4);
  if (ids.length === 0) return;
  const added = ids.includes(slug);
  const full = !added && ids.length >= 4;
  link.href = `/compare?ids=${(added || full ? ids : [...ids, slug]).join(',')}`;
  link.textContent = added
    ? 'Back to comparison'
    : full
      ? 'Comparison full (4 of 4)'
      : `Add to comparison (${ids.length + 1} of 4)`;
})();
