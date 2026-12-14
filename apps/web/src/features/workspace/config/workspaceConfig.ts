/** Opt-in rollout only. Server authorization is authoritative. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const feedbackEnabled = () => workspaceEnabled() && import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_FEEDBACK_REVIEW_ENABLED === "true";

export interface SampleTurn {
  tenantId: string; courseId: string; conversationId: string; questionId: string; answerId: string;
}

/** Only isolated builds with explicit, unambiguous synthetic turn mappings may opt in. */
export function sampleTurns(gateway = import.meta.env.VITE_PUBLIC_API_BASE_URL): SampleTurn[] {
  const raw = import.meta.env.VITE_FEEDBACK_SAMPLE_TURNS;
  if (!feedbackEnabled() || !raw || !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) return [];
  try {
    if (gateway?.trim() && new URL(gateway).origin !== window.location.origin) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const used = new Set<string>();
    const turns: SampleTurn[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object" || Object.keys(row).length !== 5) return [];
      const { tenantId, courseId, conversationId, questionId, answerId } = row;
      if (![tenantId, courseId].every(id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id)) ||
          ![conversationId, questionId, answerId].every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id))) return [];
      for (const id of [questionId, answerId]) {
        if (used.has(id)) return [];
        used.add(id);
      }
      turns.push({ tenantId, courseId, conversationId, questionId, answerId });
    }
    return turns;
  } catch { return []; }
}
