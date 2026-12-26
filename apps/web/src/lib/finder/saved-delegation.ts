/**
 * The one thing Tabulist keeps on a reader's device, and only after they press Save: the slugs
 * of their members. Never a ZIP code or a district. Browsers can refuse storage, so every call
 * reports whether it worked instead of throwing.
 */
export const DELEGATION_KEY = 'tabulist:delegation:v1';

const MOST_SAVED = 8;

/** Saved slugs, or null when nothing usable is saved or storage is refused. */
export function readSaved(): string[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(DELEGATION_KEY) ?? 'null');
    if (!Array.isArray(value) || value.length === 0 || value.length > MOST_SAVED) return null;
    return value.every((slug) => typeof slug === 'string') ? [...new Set<string>(value)] : null;
  } catch {
    return null;
  }
}

export function writeSaved(slugs: readonly string[]): boolean {
  try {
    localStorage.setItem(DELEGATION_KEY, JSON.stringify(slugs));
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
