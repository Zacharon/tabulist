/** Buttons that share a page: the device's own share sheet, or the link on the clipboard. */
export function mountShare(button: HTMLButtonElement) {
  const label = button.textContent;
  const share = async () => {
    const url = new URL(button.dataset.share ?? '/', location.origin).href;
    try {
      // On a computer the share sheet hides more than it helps; phones have a good one.
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: button.dataset.shareTitle, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      button.textContent = 'Link copied';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      button.textContent = url;
    }
    setTimeout(() => {
      button.textContent = label;
    }, 4000);
  };
  button.addEventListener('click', share);
  button.hidden = false;
  return () => button.removeEventListener('click', share);
}
