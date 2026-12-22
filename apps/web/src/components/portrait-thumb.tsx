/**
 * A member's official portrait at list size, beside the name in Explore, Compare and the Home
 * table (DESIGN.md "Portraits"). Every row in those lists is a member of Congress, whose
 * official portraits come from one public-domain collection, so every row gets the same frame:
 * the photo, or the same tile saying "No photo" when none is on file. Decorative for assistive
 * technology: the name beside it is the link text, and the member record carries the credit.
 * Never on race pages, where most challengers have no official photo.
 */
const SIZES = {
  sm: 'portrait-thumb',
  md: 'portrait-thumb portrait-thumb-md',
  lg: 'portrait-thumb portrait-thumb-lg',
} as const;

export function PortraitThumb({
  url,
  size = 'sm',
  vacant = false,
}: {
  url: string | null;
  /** An empty seat has nobody to photograph, so its tile says nothing. */
  vacant?: boolean;
  size?: keyof typeof SIZES;
}) {
  return (
    <span aria-hidden="true" className={SIZES[size]} data-portrait={url ? 'present' : 'missing'}>
      {url ? (
        // biome-ignore lint/performance/noImgElement: files are pre-sized, same-origin and cached immutably, so next/image would only add a second hop
        <img src={url} alt="" width={225} height={275} loading="lazy" decoding="async" />
      ) : vacant ? null : (
        'No photo'
      )}
    </span>
  );
}
