import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import type { Scope } from "../../workspace/api/workspaceApi.types";

// The HTTP path already includes any course, cursor and filters sent to Chat.
// The same message can be reached from both a course and the all-courses view.
export function requestKey(scope: Scope, path: string) {
  return JSON.stringify([scope.userId, scope.tenantId, path]);
}

/** Only pending writes and unexpired deadlines survive a view change. */
export class FeedbackRequests {
  private pending = new Set<string>();
  private deadlines = new Map<string, number>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private notify() { this.listeners.forEach(listener => listener()); }

  status(key: string) {
    if (this.pending.has(key)) return "pending";
    const deadline = this.deadlines.get(key);
    return deadline && deadline > Date.now() ? deadline : undefined;
  }

  private remember(key: string, deadline: number) {
    if (deadline <= Math.max(Date.now(), this.deadlines.get(key) ?? 0)) return;
    this.deadlines.set(key, deadline);
    const expire = () => {
      if (this.deadlines.get(key) !== deadline) return;
      const delay = deadline - Date.now();
      if (delay > 0) {
        window.setTimeout(expire, Math.min(delay, 2_147_483_647));
        return;
      }
      this.deadlines.delete(key);
      this.notify();
    };
    expire();
  }

  async run<T>(key: string, method: "GET" | "POST", send: () => Promise<T>): Promise<T> {
    const status = this.status(key);
    if (status === "pending") throw new WorkspaceError("aborted");
    if (status !== undefined) throw new WorkspaceError("http", 429, undefined, status);
    if (method === "POST") {
      this.pending.add(key);
      this.notify();
    }
    try {
      return await send();
    } catch (error) {
      if (error instanceof WorkspaceError && error.retryAt) this.remember(key, error.retryAt);
      throw error;
    } finally {
      if (method === "POST") {
        this.pending.delete(key);
        this.notify();
      }
    }
  }
}
