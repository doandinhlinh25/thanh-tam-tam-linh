import { useState } from "react";

/**
 * The workspace is rebuilt whenever the session is rechecked (returning to the browser tab), so
 * half-typed management forms are kept here, in memory only, keyed by account and organisation.
 */
const drafts = new Map<string, unknown>();

export function useDraft<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? drafts.get(key) as T : initial));
  return [value, next => { drafts.set(key, next); setValue(next); }];
}

export function clearDrafts(prefix = "") {
  for (const key of [...drafts.keys()]) if (key.startsWith(prefix)) drafts.delete(key);
}
