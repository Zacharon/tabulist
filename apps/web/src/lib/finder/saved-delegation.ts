/** Save just the roster Congress and member slugs. No district or ZIP code. */
export const DELEGATION_KEY = 'tabulist:delegation:v1';

export interface SavedDelegation {
  /** Older saves had no Congress. They may be forgotten, but cannot be restored automatically. */
  congress: number | null;
  slugs: string[];
}

function validSlugs(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 8 &&
    value.every(
      (slug) =>
        typeof slug === 'string' && slug.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug),
    ) &&
    new Set(value).size === value.length
  );
}

const validCongress = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 200;

export function readSaved(): SavedDelegation | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(DELEGATION_KEY) ?? 'null');
    if (validSlugs(value)) return { congress: null, slugs: value };
    if (!value || typeof value !== 'object' || !('congress' in value) || !('slugs' in value))
      return null;
    return validCongress(value.congress) && validSlugs(value.slugs)
      ? { congress: value.congress, slugs: value.slugs }
      : null;
  } catch {
    return null;
  }
}

export function writeSaved(slugs: readonly string[], congress: number): boolean {
  if (!validSlugs(slugs) || !validCongress(congress)) return false;
  try {
    localStorage.setItem(DELEGATION_KEY, JSON.stringify({ congress, slugs }));
    return true;
  } catch {
    return false;
  }
}

export function forgetSaved(): boolean {
  try {
    localStorage.removeItem(DELEGATION_KEY);
    return true;
  } catch {
    return false;
  }
}

/** A clear in another tab should also clear the restored choice here. */
export function isDelegationEvent(event: StorageEvent) {
  try {
    return (
      event.storageArea === localStorage && (event.key === DELEGATION_KEY || event.key === null)
    );
  } catch {
    return false;
  }
}
