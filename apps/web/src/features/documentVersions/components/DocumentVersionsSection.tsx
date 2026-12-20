import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { readOptions, usePageVisible } from "../../workspace/model/readQueries";
import { documentVersionsApi, type DocumentVersionsApi } from "../api/documentVersionsApi";
import type {
  DocumentVersion,
  VersionOperationReceipt,
  VersionScope,
} from "../api/documentVersionsApi.types";
import {
  createVersionIdempotencyKey,
  describeVersionError,
  type VersionErrorPresentation,
} from "../model/validation";
import { ReplaceVersionForm } from "./ReplaceVersionForm";
import { VersionDetailPanel } from "./VersionDetailPanel";
import { VersionErrorBanner } from "./VersionErrorBanner";
import { VersionHistoryTable, type PendingConfirmation } from "./VersionHistoryTable";
import "./documentVersions.css";

const PAGE_SIZE = 20;
const OPERATION_POLL_MS = 3000;
const PURGE_POLL_MS = 5000;

export interface DocumentVersionsSectionProps {
  scope: VersionScope;
  canManage: boolean;
  onAcceptedMutation?: () => void;
  api?: DocumentVersionsApi;
}

function versionsQueryKey(scope: VersionScope, ...rest: unknown[]) {
  return ["document-versions", scope.userId, scope.tenantId, scope.courseId, scope.documentId, ...rest] as const;
}

export default function DocumentVersionsSection({
  scope,
  canManage,
  onAcceptedMutation,
  api = documentVersionsApi,
}: DocumentVersionsSectionProps) {
  const { session } = useAuthSession();
  const queryClient = useQueryClient();
  const visible = usePageVisible();

  const [page, setPage] = useState(1);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [showReplace, setShowReplace] = useState(false);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [activeOperation, setActiveOperation] = useState<VersionOperationReceipt | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [replaceError, setReplaceError] = useState<VersionErrorPresentation | null>(null);
  const [actionError, setActionError] = useState<VersionErrorPresentation | null>(null);
  const [mutating, setMutating] = useState(false);

  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const handledAcceptedOpRef = useRef<string | null>(null);
  const restoreIntentRef = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const listQuery = useQuery({
    ...readOptions,
    queryKey: versionsQueryKey(scope, "list", page),
    queryFn: ({ signal }) => api.list(scope, page, PAGE_SIZE, signal),
    refetchInterval: (q) =>
      visible &&
      q.state.status === "success" &&
      q.state.data?.items.some((item) => item.state === "PURGING")
        ? PURGE_POLL_MS
        : false,
    refetchIntervalInBackground: false,
  });

  const detailQuery = useQuery({
    ...readOptions,
    queryKey: versionsQueryKey(scope, "detail", selectedVersion),
    enabled: selectedVersion !== null && listQuery.isSuccess,
    queryFn: ({ signal }) => api.detail(scope, selectedVersion!, signal),
    refetchInterval: (q) =>
      visible && q.state.status === "success" && q.state.data?.state === "PURGING"
        ? PURGE_POLL_MS
        : false,
    refetchIntervalInBackground: false,
  });

  const operationQuery = useQuery({
    ...readOptions,
    queryKey: versionsQueryKey(scope, "operation", activeOperation?.operationId),
    enabled: Boolean(activeOperation && activeOperation.state === "UPLOADING" && visible),
    queryFn: ({ signal }) => api.operation(scope, activeOperation!.operationId, signal),
    refetchInterval: (q) =>
      visible && q.state.status === "success" && q.state.data?.state === "UPLOADING"
        ? OPERATION_POLL_MS
        : false,
    refetchIntervalInBackground: false,
  });

  // Trigger session revalidation on 401/CSRF read errors without throwing.
  const listError = useMemo(
    () => (listQuery.isError ? describeVersionError(listQuery.error) : null),
    [listQuery.isError, listQuery.error],
  );
  const detailError = useMemo(
    () => (detailQuery.isError ? describeVersionError(detailQuery.error) : null),
    [detailQuery.isError, detailQuery.error],
  );
  const operationError = useMemo(
    () => (operationQuery.isError ? describeVersionError(operationQuery.error) : null),
    [operationQuery.isError, operationQuery.error],
  );

  useEffect(() => {
    if (listError?.revalidateSession || detailError?.revalidateSession || operationError?.revalidateSession) {
      session.revalidate();
    }
  }, [listError?.revalidateSession, detailError?.revalidateSession, operationError?.revalidateSession, session]);

  function refreshAllVersions() {
    setConfirmation(null);
    void queryClient.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === "document-versions" &&
        q.queryKey[1] === scope.userId &&
        q.queryKey[2] === scope.tenantId &&
        q.queryKey[3] === scope.courseId &&
        q.queryKey[4] === scope.documentId &&
        (q.queryKey[5] === "list" || q.queryKey[5] === "detail"),
    });
  }

  function handleReceipt(receipt: VersionOperationReceipt) {
    setActiveOperation(receipt);
    if (receipt.state === "ACCEPTED") {
      if (handledAcceptedOpRef.current !== receipt.operationId) {
        handledAcceptedOpRef.current = receipt.operationId;
        refreshAllVersions();
        onAcceptedMutation?.();
      }
      setStatusNotice(
        receipt.acceptedVersion !== null
          ? `Đã tiếp nhận phiên bản v${receipt.acceptedVersion} vào hàng đợi xử lý (chưa phải hoàn tất xử lý). Theo dõi tiến trình xử lý phía trên.`
          : "Yêu cầu phiên bản đã được tiếp nhận vào hàng đợi xử lý.",
      );
    } else if (receipt.state === "ABORTED") {
      restoreIntentRef.current = null;
      setStatusNotice(null);
    }
  }

  useEffect(() => {
    if (!operationQuery.data) return;
    handleReceipt(operationQuery.data);
  }, [operationQuery.data]);

  async function runMutation<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (busyRef.current) throw new Error("Mutation already in flight");
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    busyRef.current = true;
    setMutating(true);
    try {
      return await fn(controller.signal);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setMutating(false);
    }
  }

  async function handleReplace(file: File, expectedVersion: number, idempotencyKey: string) {
    setReplaceError(null);
    setActionError(null);
    setStatusNotice(null);
    try {
      const receipt = await runMutation((signal) =>
        session.withCsrf(scope.userId, (csrf) =>
          api.replace(scope, { file, expectedVersion, idempotencyKey }, csrf, signal),
        ),
      );
      if (!mountedRef.current) return;
      setShowReplace(false);
      handleReceipt(receipt);
    } catch (error) {
      if (!mountedRef.current) return;
      const presented = describeVersionError(error);
      setReplaceError(presented);
      if (presented.revalidateSession) session.revalidate();
      throw error;
    }
  }

  async function handleConfirmAction() {
    if (!confirmation || !listQuery.data) return;
    const expectedVersion = listQuery.data.currentVersion;
    const targetVersion = confirmation.version.documentVersion;
    setActionError(null);
    setStatusNotice(null);

    if (confirmation.kind === "restore") {
      const fingerprint = `${expectedVersion}:${targetVersion}`;
      if (
        !restoreIntentRef.current ||
        restoreIntentRef.current.fingerprint !== fingerprint ||
        actionError?.rotateIdempotencyKey
      ) {
        restoreIntentRef.current = {
          fingerprint,
          key: createVersionIdempotencyKey("restore"),
        };
      }
      const key = restoreIntentRef.current.key;
      try {
        const receipt = await runMutation((signal) =>
          session.withCsrf(scope.userId, (csrf) =>
            api.restore(scope, { version: targetVersion, expectedVersion, idempotencyKey: key }, csrf, signal),
          ),
        );
        if (!mountedRef.current) return;
        restoreIntentRef.current = null;
        setConfirmation(null);
        handleReceipt(receipt);
      } catch (error) {
        if (!mountedRef.current) return;
        const presented = describeVersionError(error);
        if (presented.rotateIdempotencyKey) restoreIntentRef.current = null;
        setActionError(presented);
        if (presented.revalidateSession) session.revalidate();
      }
      return;
    }

    // Purge: idempotent resource transition, NO Idempotency-Key.
    try {
      const updated = await runMutation((signal) =>
        session.withCsrf(scope.userId, (csrf) =>
          api.purge(scope, { version: targetVersion, expectedVersion }, csrf, signal),
        ),
      );
      if (!mountedRef.current) return;
      setConfirmation(null);
      setStatusNotice(
        updated.state === "PURGED"
          ? `Phiên bản v${updated.documentVersion} đã được xóa vĩnh viễn (tombstone).`
          : `Đã tiếp nhận xóa vĩnh viễn phiên bản v${updated.documentVersion}. Hệ thống đang dọn dẹp tệp nguồn và vector…`,
      );
      refreshAllVersions();
    } catch (error) {
      if (!mountedRef.current) return;
      const presented = describeVersionError(error);
      setActionError(presented);
      if (presented.revalidateSession) session.revalidate();
    }
  }

  const currentVersion = listQuery.data?.currentVersion;
  const operationUploading = activeOperation?.state === "UPLOADING";
  const mutationsBusy = mutating || operationUploading;

  return (
    <section className="detail-section doc-versions-section" aria-label="Lịch sử phiên bản tài liệu">
      <div className="doc-versions-header">
        <div>
          <h4>Lịch sử phiên bản</h4>
          {currentVersion !== undefined && (
            <p className="muted-copy">Phiên bản hiện tại: v{currentVersion}</p>
          )}
        </div>
        <div className="doc-versions-header-actions">
          <Button
            type="button"
            icon="refresh"
            disabled={listQuery.isFetching || mutating}
            onClick={() => void listQuery.refetch()}
          >
            Làm mới phiên bản
          </Button>
          {canManage && currentVersion !== undefined && !listError?.featureDisabled && (
            <Button
              type="button"
              variant="primary"
              disabled={mutationsBusy}
              onClick={() => {
                setConfirmation(null);
                setReplaceError(null);
                setShowReplace((open) => !open);
              }}
            >
              {showReplace ? "Đóng form thay thế" : "Thay thế PDF"}
            </Button>
          )}
        </div>
      </div>

      {activeOperation && (
        <div
          className={`doc-versions-operation-banner ${
            activeOperation.state === "ACCEPTED"
              ? "doc-versions-operation-banner--accepted"
              : activeOperation.state === "ABORTED"
                ? "doc-versions-operation-banner--aborted"
                : ""
          }`}
          role={activeOperation.state === "ABORTED" ? "alert" : "status"}
        >
          <strong>
            Tiến trình phiên bản ({activeOperation.operationId.slice(0, 14)}…):{" "}
            {activeOperation.state === "UPLOADING"
              ? "Đang tải lên & xác nhận (UPLOADING)…"
              : activeOperation.state === "ACCEPTED"
                ? `Đã tiếp nhận (ACCEPTED · v${activeOperation.acceptedVersion ?? activeOperation.currentVersion})`
                : "Đã bị hủy (ABORTED)"}
          </strong>
          {activeOperation.state === "UPLOADING" && (
            <div className="doc-versions-actions">
              <p className="muted-copy">
                {visible
                  ? "Đang tự động kiểm tra trạng thái tiếp nhận mỗi 3 giây…"
                  : "Tạm dừng kiểm tra khi trang bị ẩn."}
              </p>
              <Button
                type="button"
                variant="ghost"
                disabled={operationQuery.isFetching}
                onClick={() => void operationQuery.refetch()}
              >
                Kiểm tra ngay
              </Button>
            </div>
          )}
          {activeOperation.state === "ABORTED" && (
            <p>
              Yêu cầu trước đã bị hủy trên máy chủ. Bạn có thể gửi lại thao tác mới (hệ thống sẽ tự cấp khóa chống trùng lặp mới).
            </p>
          )}
          {operationError && (
            <>
              <VersionErrorBanner error={operationError} onRetry={() => void operationQuery.refetch()} />
              <div className="doc-versions-actions">
                <Button type="button" variant="ghost" onClick={() => setActiveOperation(null)}>
                  Đóng thông báo tiến trình
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {statusNotice && (
        <p className="live-notice" role="status">
          {statusNotice}
        </p>
      )}

      {actionError && (
        <VersionErrorBanner
          error={actionError}
          onRetry={confirmation ? () => void handleConfirmAction() : undefined}
          onRefreshVersions={refreshAllVersions}
        />
      )}

      {showReplace && canManage && currentVersion !== undefined && (
        <ReplaceVersionForm
          expectedVersion={currentVersion}
          submitting={mutating}
          error={replaceError}
          onSubmit={handleReplace}
          onCancel={() => {
            setShowReplace(false);
            setReplaceError(null);
          }}
          onRefreshVersions={refreshAllVersions}
          onClearError={() => setReplaceError(null)}
        />
      )}

      {listError ? (
        <VersionErrorBanner
          error={listError}
          onRetry={() => void listQuery.refetch()}
          onRefreshVersions={refreshAllVersions}
        />
      ) : listQuery.isPending ? (
        <p role="status">Đang tải lịch sử phiên bản…</p>
      ) : listQuery.data ? (
        <VersionHistoryTable
          pageData={listQuery.data}
          canManage={canManage}
          mutationsBusy={mutationsBusy}
          selectedVersion={selectedVersion}
          confirmation={confirmation}
          onSelectVersion={(v) => setSelectedVersion((cur) => (cur === v ? null : v))}
          onRequestRestore={(version: DocumentVersion) => {
            setShowReplace(false);
            setActionError(null);
            setConfirmation({ kind: "restore", version });
          }}
          onRequestPurge={(version: DocumentVersion) => {
            setShowReplace(false);
            setActionError(null);
            setConfirmation({ kind: "purge", version });
          }}
          onConfirmAction={() => void handleConfirmAction()}
          onCancelConfirm={() => {
            setConfirmation(null);
            setActionError(null);
          }}
          onPageChange={(nextPage) => {
            setSelectedVersion(null);
            setConfirmation(null);
            setPage(nextPage);
          }}
        />
      ) : null}

      {selectedVersion !== null && (
        <VersionDetailPanel
          versionNumber={selectedVersion}
          detail={detailQuery.data}
          isPending={detailQuery.isPending}
          isFetching={detailQuery.isFetching}
          error={detailError}
          onRefresh={() => void detailQuery.refetch()}
          onClose={() => setSelectedVersion(null)}
        />
      )}
    </section>
  );
}
