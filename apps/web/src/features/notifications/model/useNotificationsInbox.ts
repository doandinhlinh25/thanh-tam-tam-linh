import { useCallback, useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  describeNotificationError,
  notificationsApi,
} from "../api/notificationsApi";
import {
  NotificationError,
  type DescribedNotificationError,
  type NotificationItem,
  type NotificationsPageData,
} from "../api/notificationsApi.types";
import { notificationsEnabled } from "../config/notificationsConfig";

export type NotificationFilter = "all" | "unread";

export interface UnreadBadgeInfo {
  /** Exact count when <= 20 and nextCursor is null; null when hidden or indeterminate. */
  label: string | null;
  ariaSummary: string;
}

export function notificationsKey(userId: string, ...parts: unknown[]) {
  return ["notifications", userId, ...parts] as const;
}

export function deriveUnreadBadge(
  page: NotificationsPageData | undefined,
): UnreadBadgeInfo {
  if (!page) {
    return { label: null, ariaSummary: "Thông báo" };
  }
  const count = page.items.length;
  if (count === 0 && page.nextCursor === null) {
    return { label: null, ariaSummary: "Thông báo, không có tin chưa đọc" };
  }
  if (count === 0 && page.nextCursor !== null) {
    return {
      label: "•",
      ariaSummary: "Thông báo, có thể có tin chưa đọc ở trang tiếp theo",
    };
  }
  if (page.nextCursor !== null) {
    return {
      label: `${count}+`,
      ariaSummary: `Thông báo, ít nhất ${count} tin chưa đọc`,
    };
  }
  return {
    label: String(count),
    ariaSummary: `Thông báo, ${count} tin chưa đọc`,
  };
}

export function useUnreadBadge(userId: string, enabled = notificationsEnabled()) {
  useEffect(() => {
    return () => {
      notificationsApi.clearCsrfCache(userId);
    };
  }, [userId]);

  const query = useQuery({
    queryKey: notificationsKey(userId, "badge"),
    queryFn: ({ signal }) =>
      notificationsApi.list({ limit: 20, unreadOnly: true, signal }),
    enabled: Boolean(enabled && userId),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });

  const errorInfo = query.isError ? describeNotificationError(query.error) : null;
  const badge =
    query.isSuccess && !errorInfo
      ? deriveUnreadBadge(query.data)
      : { label: null, ariaSummary: "Thông báo" };

  return { query, badge, errorInfo };
}

export function useNotificationsInbox(
  userId: string,
  filter: NotificationFilter,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(new Set());
  const [actionNotice, setActionNotice] =
    useState<DescribedNotificationError | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailById, setDetailById] = useState<Record<string, NotificationItem>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const activeUserIdRef = useRef<string | null>(userId);

  // Clear in-memory CSRF cache when unmounting /notifications or switching users.
  useEffect(() => {
    activeUserIdRef.current = userId;
    return () => {
      activeUserIdRef.current = null;
      detailAbortRef.current?.abort();
      notificationsApi.clearCsrfCache(userId);
    };
  }, [userId]);

  // Reset local transient state when userId or filter changes.
  useEffect(() => {
    detailAbortRef.current?.abort();
    setActionNotice(null);
    setExpandedId(null);
    setDetailLoadingId(null);
  }, [userId, filter]);

  useEffect(() => {
    setRemovedIds(new Set());
    setDetailById({});
  }, [userId]);

  const listQuery = useInfiniteQuery({
    queryKey: notificationsKey(userId, "list", filter),
    queryFn: ({ pageParam, signal }) =>
      notificationsApi.list({
        limit: 20,
        unreadOnly: filter === "unread",
        cursor: pageParam ?? undefined,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(enabled && userId),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const pages = listQuery.data?.pages ?? [];
  const rawItems = pages.flatMap((page) => page.items);
  // Deduplicate by id across pages and filter out any 404-pruned items.
  const seen = new Set<string>();
  const items: NotificationItem[] = [];
  for (const item of rawItems) {
    if (seen.has(item.id) || removedIds.has(item.id)) continue;
    seen.add(item.id);
    items.push(detailById[item.id] ?? item);
  }

  const lastPage = pages.length > 0 ? pages[pages.length - 1] : undefined;
  const hasNextCursor = lastPage ? lastPage.nextCursor !== null : false;
  const listError = listQuery.isError
    ? describeNotificationError(listQuery.error)
    : null;

  const refresh = useCallback(() => {
    setActionNotice(null);
    setRemovedIds(new Set());
    setDetailById({});
    void queryClient.invalidateQueries({
      queryKey: notificationsKey(userId),
    });
  }, [queryClient, userId]);

  const inspectDetail = useCallback(
    async (notificationId: string) => {
      detailAbortRef.current?.abort();
      if (expandedId === notificationId) {
        setExpandedId(null);
        setDetailLoadingId(null);
        return;
      }
      const controller = new AbortController();
      detailAbortRef.current = controller;
      setActionNotice(null);
      setExpandedId(notificationId);
      setDetailLoadingId(notificationId);
      try {
        const fresh = await notificationsApi.get(notificationId, controller.signal);
        if (controller.signal.aborted) return;
        setDetailById((prev) => ({ ...prev, [notificationId]: fresh }));
      } catch (error) {
        if (controller.signal.aborted) return;
        const described = describeNotificationError(error);
        setActionNotice(described);
        if (described.category === "not-found") {
          setRemovedIds((prev) => new Set(prev).add(notificationId));
          setExpandedId((curr) => (curr === notificationId ? null : curr));
          void queryClient.invalidateQueries({
            queryKey: notificationsKey(userId, "badge"),
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setDetailLoadingId((curr) => (curr === notificationId ? null : curr));
        }
      }
    },
    [expandedId, queryClient, userId],
  );

  const toggleRead = useCallback(
    async (item: NotificationItem) => {
      if (pendingIds.has(item.id)) return;
      setActionNotice(null);
      setPendingIds((prev) => new Set(prev).add(item.id));
      try {
        const updated = await notificationsApi.setRead(userId, item.id, !item.read);
        if (activeUserIdRef.current !== userId) return;
        setDetailById((prev) => ({ ...prev, [item.id]: updated }));
        // Update cached list pages in place and invalidate badge + opposite filter.
        queryClient.setQueryData<{
          pages: NotificationsPageData[];
          pageParams: (string | null)[];
        }>(notificationsKey(userId, "list", filter), (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items:
                filter === "unread" && updated.read
                  ? page.items.filter((row) => row.id !== updated.id)
                  : page.items.map((row) =>
                      row.id === updated.id ? updated : row,
                    ),
            })),
          };
        });
        void queryClient.invalidateQueries({
          queryKey: notificationsKey(userId, "badge"),
        });
        void queryClient.invalidateQueries({
          queryKey: notificationsKey(
            userId,
            "list",
            filter === "unread" ? "all" : "unread",
          ),
        });
      } catch (error) {
        if (activeUserIdRef.current !== userId) return;
        const described = describeNotificationError(error);
        setActionNotice(described);
        if (
          error instanceof NotificationError &&
          (error.status === 404 || error.errorCode === "RESOURCE_NOT_FOUND")
        ) {
          setRemovedIds((prev) => new Set(prev).add(item.id));
          setExpandedId((curr) => (curr === item.id ? null : curr));
          void queryClient.invalidateQueries({
            queryKey: notificationsKey(userId, "badge"),
          });
        }
      } finally {
        if (activeUserIdRef.current === userId) {
          setPendingIds((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
          });
        }
      }
    },
    [filter, pendingIds, queryClient, userId],
  );

  return {
    items,
    hasNextCursor,
    listQuery,
    listError,
    actionNotice,
    dismissActionNotice: () => setActionNotice(null),
    pendingIds,
    expandedId,
    detailLoadingId,
    refresh,
    inspectDetail,
    toggleRead,
  };
}
