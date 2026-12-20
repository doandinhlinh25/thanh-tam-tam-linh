import { useEffect, useState } from "react";
import { RetryAction } from "../../auth/components/RetryAction";
import { classifyConversationError } from "../model/validation";

interface ConversationErrorBannerProps {
  error: unknown;
  cooldownUntil?: number;
  onRetry?: () => void | Promise<unknown>;
  onDismiss?: () => void;
}

export function ConversationErrorBanner({
  error,
  cooldownUntil,
  onRetry,
  onDismiss,
}: ConversationErrorBannerProps) {
  const classified = error ? classifyConversationError(error) : null;
  const effectiveRetryAt = classified?.retryAt ?? cooldownUntil;
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    effectiveRetryAt && effectiveRetryAt > Date.now()
      ? Math.ceil((effectiveRetryAt - Date.now()) / 1000)
      : 0,
  );

  useEffect(() => {
    if (onRetry || !effectiveRetryAt || effectiveRetryAt <= Date.now()) {
      setRemainingSeconds(0);
      return;
    }
    let timer: number | undefined;
    const update = () => {
      const diff = effectiveRetryAt - Date.now();
      if (diff <= 0) {
        setRemainingSeconds(0);
        if (timer !== undefined) {
          window.clearInterval(timer);
          timer = undefined;
        }
        return;
      }
      setRemainingSeconds(Math.ceil(diff / 1000));
    };
    update();
    if (effectiveRetryAt > Date.now()) {
      timer = window.setInterval(update, 500);
    }
    return () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
      }
    };
  }, [effectiveRetryAt, onRetry]);

  if (!error || !classified || classified.kind === "aborted") return null;

  return (
    <div className="conversation-error-banner" role="alert">
      <span>
        {classified.message}
        {!onRetry && remainingSeconds > 0 ? ` (Thử lại sau ${remainingSeconds}s)` : ""}
      </span>
      <div className="conversation-cursor-actions">
        {onRetry && classified.kind !== "feature-disabled" && classified.kind !== "export-too-large" && (
          <RetryAction
            retryAt={effectiveRetryAt}
            onRetry={() => Promise.resolve(onRetry()).then(() => undefined)}
          >
            Thử lại
          </RetryAction>
        )}
        {onDismiss && (
          <button type="button" className="button" onClick={onDismiss}>
            Đóng
          </button>
        )}
      </div>
    </div>
  );
}
