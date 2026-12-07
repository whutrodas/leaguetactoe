/** localStorage that never throws (private mode, blocked storage, no window). */
function safe(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readItem(key: string): string | null {
  try {
    return safe()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string): void {
  try {
    safe()?.setItem(key, value);
  } catch {
    // Storage is full or blocked: the app still works, it just forgets.
  }
}

export function removeItem(key: string): void {
  try {
    safe()?.removeItem(key);
  } catch {
    // Nothing to do if storage is blocked.
  }
}
