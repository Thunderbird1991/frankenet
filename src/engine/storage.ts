import type { StorageLike } from './sensitivity';

/** localStorage can throw on access (privacy modes). Returns null when it is missing or blocked. */
export function safeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
