/**
 * Hides the saved page while `client.tsx` draws the view a query asks for. `visibility` keeps the
 * page's height, so nothing jumps. Hidden photos would still load, so they are left out until then.
 */
if (location.search) {
  const page = document.documentElement;
  page.setAttribute('data-pending', '');
  const style = document.createElement('style');
  style.textContent =
    '[data-pending] #main{visibility:hidden}[data-pending] #main img{display:none}';
  document.head.append(style);
  setTimeout(() => page.removeAttribute('data-pending'), 15000);
}
