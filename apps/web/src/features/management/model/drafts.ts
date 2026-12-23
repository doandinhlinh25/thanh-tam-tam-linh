import { useState, useSyncExternalStore } from "react";

/**
 * The workspace is rebuilt whenever the session is rechecked (returning to the browser tab), so
 * half-typed management forms are kept here, in memory only, keyed by account and organisation.
 * Every mounted form reads the same store, so clearing a draft also resets a rebuilt form.
 */
const drafts = new Map<string, unknown>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useDraft<T>(key: string, initial: T): [T, (value: T | ((current: T) => T)) => void] {
  // Kept from the first render so an absent draft always reads as the same object.
  const [fallback] = useState(initial);
  const value = useSyncExternalStore(subscribe, () => (drafts.has(key) ? drafts.get(key) as T : fallback));
  return [value, next => {
    const current = drafts.has(key) ? drafts.get(key) as T : fallback;
    drafts.set(key, typeof next === "function" ? (next as (value: T) => T)(current) : next);
    changed();
  }];
}

export function clearDrafts(prefix = "") {
  for (const key of [...drafts.keys()]) if (key.startsWith(prefix)) drafts.delete(key);
  changed();
}

/**
 * An edit of an existing record keeps only the fields that differ from it, so untouched fields follow
 * the record and saving never sends back a value someone else has since changed.
 */
export function changedFields<T extends object>(record: T, edit: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(edit).filter(([key, value]) => value !== record[key as keyof T])) as Partial<T>;
}
