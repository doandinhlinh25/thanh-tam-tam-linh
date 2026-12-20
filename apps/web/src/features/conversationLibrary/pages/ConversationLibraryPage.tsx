import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, TenantSummary } from "../../workspace/api/workspaceApi.types";
import { readOptions, workspaceKey } from "../../workspace/model/readQueries";
import { conversationLibraryApi as defaultApi } from "../api/conversationLibraryApi";
import type {
  ConversationLibraryApi,
  ConversationListQuery,
  ConversationPatchInput,
  ExportFormat,
} from "../api/conversationLibraryApi.types";
import { classifyConversationError } from "../model/validation";
import { ConversationDetailPanel } from "../components/ConversationDetailPanel";
import { ConversationErrorBanner } from "../components/ConversationErrorBanner";
import {
  ConversationFilterBar,
  type ConversationFilterState,
} from "../components/ConversationFilterBar";
import { ConversationList } from "../components/ConversationList";
import "../components/conversationLibrary.css";

interface ConversationLibraryPageProps {
  userId: string;
  tenant: TenantSummary;
  api?: ConversationLibraryApi;
  coursesOverride?: CourseSummary[];
  onDownload?: (blob: Blob, filename: string) => void;
}

const DEFAULT_FILTERS: ConversationFilterState = {
  q: "",
  courseId: "",
  archived: "active",
  pinned: "all",
  limit: 20,
};

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export default function ConversationLibraryPage({
  userId,
  tenant,
  api = defaultApi,
  coursesOverride,
  onDownload = triggerBrowserDownload,
}: ConversationLibraryPageProps) {
  const { state: authState, session } = useAuthSession();
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<ConversationFilterState>(DEFAULT_FILTERS);
  const [cursorStack, setCursorStack] = useState<Array<string | undefined>>([undefined]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionNotice, setActionNotice] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  const busyRef = useRef(false);
  const activeScopeRef = useRef(`${userId}:${tenant.id}`);
  const selectedIdRef = useRef<string | null>(null);
  const patchAbortRef = useRef<AbortController | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    activeScopeRef.current = `${userId}:${tenant.id}`;
    selectedIdRef.current = null;
    patchAbortRef.current?.abort();
    exportAbortRef.current?.abort();
    setFilters(DEFAULT_FILTERS);
    setCursorStack([undefined]);
    setSelectedId(null);
    setActionError(null);
    setActionNotice(undefined);
    setIsBusy(false);
    busyRef.current = false;
    return () => {
      patchAbortRef.current?.abort();
      exportAbortRef.current?.abort();
    };
  }, [userId, tenant.id]);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const pageNumber = cursorStack.length;

  const listQueryParams: ConversationListQuery = useMemo(
    () => ({
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
      archived: filters.archived,
      ...(filters.pinned !== "all" ? { pinned: filters.pinned } : {}),
      limit: filters.limit,
      ...(currentCursor ? { cursor: currentCursor } : {}),
    }),
    [filters, currentCursor],
  );

  const coursesQuery = useQuery({
    ...readOptions,
    enabled: coursesOverride === undefined,
    queryKey: workspaceKey({ userId, tenantId: tenant.id }, "courses", 1),
    queryFn: ({ signal }) => workspaceApi.courses(tenant.id, 1, signal),
  });

  const courses = coursesOverride ?? coursesQuery.data?.courses ?? [];
  const coursesById = useMemo(
    () => new Map(courses.map((course) => [course.id, course])),
    [courses],
  );

  const listQuery = useQuery({
    queryKey: [userId, tenant.id, "conversationLibrary", "list", listQueryParams],
    queryFn: ({ signal }) => api.list(tenant.id, listQueryParams, signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  const detailQuery = useQuery({
    queryKey: [userId, tenant.id, "conversationLibrary", "detail", selectedId],
    enabled: selectedId !== null,
    queryFn: ({ signal }) => api.detail(tenant.id, selectedId!, signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (listQuery.isError && authState.phase === "authenticated") {
      const classified = classifyConversationError(listQuery.error);
      if (classified.shouldRevalidate) {
        void session.revalidate();
      }
    }
  }, [listQuery.isError, listQuery.error, authState.phase, session]);

  useEffect(() => {
    if (detailQuery.isError && authState.phase === "authenticated") {
      const classified = classifyConversationError(detailQuery.error);
      if (classified.shouldRevalidate) {
        void session.revalidate();
      }
    }
  }, [detailQuery.isError, detailQuery.error, authState.phase, session]);

  async function refreshConversationQueries() {
    await queryClient.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === userId &&
        query.queryKey[1] === tenant.id &&
        query.queryKey[2] === "conversationLibrary",
    });
  }

  function handleFilterChange(next: ConversationFilterState) {
    setFilters(next);
    setCursorStack([undefined]);
    setActionError(null);
    setActionNotice(undefined);
  }

  function handleSelect(conversationId: string) {
    if (selectedIdRef.current !== conversationId) {
      exportAbortRef.current?.abort();
    }
    selectedIdRef.current = conversationId;
    setSelectedId(conversationId);
    setActionError(null);
    setActionNotice(undefined);
  }

  function handleCloseDetail() {
    exportAbortRef.current?.abort();
    selectedIdRef.current = null;
    setSelectedId(null);
    setActionError(null);
    setActionNotice(undefined);
  }

  async function handlePatch(input: ConversationPatchInput): Promise<boolean> {
    if (!selectedId || busyRef.current) return false;
    const scopeAtStart = `${userId}:${tenant.id}`;
    const targetId = selectedId;
    busyRef.current = true;
    setIsBusy(true);
    setActionError(null);
    setActionNotice(undefined);

    const controller = new AbortController();
    patchAbortRef.current = controller;

    try {
      const updated = await session.withCsrf(userId, (csrfToken) =>
        api.patch(tenant.id, targetId, input, csrfToken, controller.signal),
      );
      if (activeScopeRef.current !== scopeAtStart) return false;
      queryClient.setQueryData(
        [userId, tenant.id, "conversationLibrary", "detail", targetId],
        updated,
      );
      await refreshConversationQueries();
      if (activeScopeRef.current !== scopeAtStart || selectedIdRef.current !== targetId) {
        return false;
      }
      if (input.title !== undefined) {
        setActionNotice("Đã cập nhật tiêu đề hội thoại.");
      } else if (input.pinned !== undefined) {
        setActionNotice(input.pinned ? "Đã ghim hội thoại." : "Đã bỏ ghim hội thoại.");
      } else if (input.archived !== undefined) {
        setActionNotice(input.archived ? "Đã lưu trữ hội thoại." : "Đã khôi phục hội thoại.");
      }
      return true;
    } catch (error) {
      if (activeScopeRef.current !== scopeAtStart) return false;
      const classified = classifyConversationError(error);
      if (classified.shouldRevalidate) {
        void session.revalidate();
      }
      if (classified.shouldRefresh) {
        await refreshConversationQueries();
      }
      if (activeScopeRef.current === scopeAtStart && selectedIdRef.current === targetId) {
        setActionError(error);
      }
      return false;
    } finally {
      if (patchAbortRef.current === controller) {
        patchAbortRef.current = null;
      }
      busyRef.current = false;
      if (activeScopeRef.current === scopeAtStart) {
        setIsBusy(false);
      }
    }
  }

  async function handleExport(format: ExportFormat) {
    if (!selectedId || busyRef.current) return;
    const scopeAtStart = `${userId}:${tenant.id}`;
    const targetId = selectedId;
    busyRef.current = true;
    setIsBusy(true);
    setActionError(null);
    setActionNotice(undefined);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const result = await api.exportConversation(
        tenant.id,
        targetId,
        format,
        controller.signal,
      );
      if (activeScopeRef.current !== scopeAtStart || selectedIdRef.current !== targetId) return;
      onDownload(result.blob, result.filename);
      setActionNotice(`Đã xuất hội thoại (${result.filename}).`);
    } catch (error) {
      if (activeScopeRef.current !== scopeAtStart) return;
      const classified = classifyConversationError(error);
      if (classified.shouldRevalidate) {
        void session.revalidate();
      }
      if (classified.shouldRefresh) {
        await refreshConversationQueries();
      }
      if (activeScopeRef.current === scopeAtStart && selectedIdRef.current === targetId) {
        setActionError(error);
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      busyRef.current = false;
      if (activeScopeRef.current === scopeAtStart) {
        setIsBusy(false);
      }
    }
  }

  const listCooldown = api.getCooldownUntil(tenant.id, "list");
  const detailCooldown = selectedId
    ? api.getCooldownUntil(tenant.id, `detail:${selectedId}`)
    : undefined;
  const actionCooldown = selectedId
    ? api.getCooldownUntil(tenant.id, `patch:${selectedId}`) ??
      api.getCooldownUntil(tenant.id, `export:${selectedId}`) ??
      (classifyConversationError(actionError).retryAt)
    : undefined;

  return (
    <div className="conversation-library">
      <div className="conversation-library-header">
        <div>
          <h2 style={{ margin: 0 }}>Lịch sử hội thoại của bạn</h2>
          <p className="muted-copy" style={{ margin: "0.25rem 0 0" }}>
            Tìm kiếm theo tiêu đề, ghim, lưu trữ/khôi phục và xuất bản sao hội thoại trong{" "}
            <strong>{tenant.name}</strong>.
          </p>
        </div>
      </div>

      <ConversationFilterBar
        filters={filters}
        courses={courses}
        coursesLoading={coursesQuery.isPending && coursesOverride === undefined}
        onChange={handleFilterChange}
      />

      {listQuery.isError && (
        <ConversationErrorBanner
          error={listQuery.error}
          cooldownUntil={listCooldown}
          onRetry={() => void listQuery.refetch()}
        />
      )}

      <div className="conversation-library-grid">
        <ConversationList
          items={listQuery.data?.items ?? []}
          coursesById={coursesById}
          selectedId={selectedId}
          pageNumber={pageNumber}
          hasPrev={cursorStack.length > 1}
          nextCursor={listQuery.data?.nextCursor ?? null}
          isLoading={listQuery.isPending}
          onSelect={handleSelect}
          onPrevPage={() => {
            setCursorStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
          }}
          onNextPage={() => {
            const next = listQuery.data?.nextCursor;
            if (next) {
              setCursorStack((prev) => [...prev, next]);
            }
          }}
          onFirstPage={() => {
            setCursorStack([undefined]);
          }}
        />

        <ConversationDetailPanel
          detail={detailQuery.data}
          coursesById={coursesById}
          isLoading={selectedId !== null && detailQuery.isPending}
          detailError={detailQuery.isError ? detailQuery.error : null}
          detailCooldownUntil={detailCooldown}
          actionError={actionError}
          actionNotice={actionNotice}
          cooldownUntil={actionCooldown}
          isBusy={isBusy}
          onRetryDetail={() => void detailQuery.refetch()}
          onDismissActionError={() => setActionError(null)}
          onPatch={handlePatch}
          onExport={handleExport}
          onClose={handleCloseDetail}
        />
      </div>
    </div>
  );
}
