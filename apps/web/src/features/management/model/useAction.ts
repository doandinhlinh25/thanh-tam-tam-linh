import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/apiError";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { describeManagementError } from "./labels";

export const manageKey = (userId: string, tenantId: string, ...rest: unknown[]) => ["manage", userId, tenantId, ...rest];

/** One write at a time: CSRF from the session, then refresh everything this tenant shows. */
export function useAction(userId: string) {
  const { session } = useAuthSession();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(write: (csrf: string) => Promise<unknown>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      await session.withCsrf(userId, write);
      setNotice(done);
      return true;
    } catch (failure) {
      setError(describeManagementError(failure));
      if (failure instanceof ApiError && failure.status === 401) session.revalidate();
      return false;
    } finally {
      setBusy(false);
      // A failed write can still have changed something, so reload in both cases.
      void client.invalidateQueries({ predicate: q => ["manage", "workspace", "account"].includes(String(q.queryKey[0])) && q.queryKey[1] === userId });
    }
  }
  return { busy, error, notice, run, clear: () => { setError(""); setNotice(""); } };
}
