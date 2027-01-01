/** Drafts belong to the current browser tab. They never trigger writes on restore. */
export function readFormDraft<T>(key: string): T | undefined {
  if (!key) return;
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

export function storeFormDraft(key: string, value?: object): void {
  if (!key) return;
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // The form still works if browser storage is disabled or full.
  }
}
