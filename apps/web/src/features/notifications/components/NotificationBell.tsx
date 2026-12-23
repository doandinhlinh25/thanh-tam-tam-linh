import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { pathWithTenant, tenantFromSearchParams } from "../../workspace/model/tenantScope";
import { Icon } from "../../../shared/ui/Icon";
import { routes } from "../../../app/routes";
import { notificationsEnabled } from "../config/notificationsConfig";
import { useUnreadBadge } from "../model/useNotificationsInbox";
import { NotificationsInboxPanel } from "./NotificationsInboxPanel";

export interface NotificationBellProps {
  userId: string;
  /** Override for tests; defaults to VITE_NOTIFICATIONS_ENABLED && VITE_REAL_AUTH_ENABLED. */
  enabled?: boolean;
}

export function NotificationBell({ userId, enabled }: NotificationBellProps) {
  const active = enabled ?? notificationsEnabled();
  const [open, setOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const dialogId = useId();
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  const { badge, query: badgeQuery } = useUnreadBadge(userId, active);

  // Close drawer if userId changes to avoid carrying UI state across accounts.
  useEffect(() => {
    setOpen(false);
  }, [userId]);

  // Move focus into drawer when opening; return focus to bell trigger when closing.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      closeRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  // Close drawer on Escape and trap Tab/Shift+Tab focus inside modal dialog.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeEl = document.activeElement;
        if (event.shiftKey) {
          if (activeEl === first || !dialogRef.current.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !dialogRef.current.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!active) return null;

  return (
    <div className="notif-bell-root">
      <button
        ref={triggerRef}
        type="button"
        className="notif-bell-btn"
        aria-label={badge.ariaSummary}
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void badgeQuery.refetch();
        }}
      >
        <Icon name="bell" size={18} />
        {badge.label !== null && (
          <span className="notif-bell-badge" aria-hidden="true">
            {badge.label}
          </span>
        )}
      </button>

      {open && createPortal(
        <div
          className="notif-drawer-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            id={dialogId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="notif-drawer"
          >
            <header className="notif-drawer-header">
              <h2 id={titleId} className="notif-drawer-title">
                Thông báo
              </h2>
              <div className="notif-drawer-header-actions">
                <Link
                  className="notif-drawer-all-link"
                  to={pathWithTenant(routes.notifications, tenantFromSearchParams(searchParams))}
                  onClick={() => setOpen(false)}
                >
                  Xem tất cả
                </Link>
                <button
                  ref={closeRef}
                  type="button"
                  className="icon-button"
                  aria-label="Đóng hộp thông báo"
                  onClick={() => setOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
            </header>
            <div className="notif-drawer-body">
              <NotificationsInboxPanel
                key={userId}
                userId={userId}
                enabled={active}
                variant="drawer"
              />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
