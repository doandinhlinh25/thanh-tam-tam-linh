import { useEffect, useState, type PropsWithChildren } from "react";

/** The timer only enables an explicit action; it never retries a request. */
export function RetryAction({ retryAt, onRetry, children }: PropsWithChildren<{ retryAt?: number; onRetry: () => Promise<void> }>) {
  const [now, setNow] = useState(Date.now);
  const delay = Math.max(0, Math.ceil(((retryAt ?? 0) - now) / 1000));
  useEffect(() => {
    setNow(Date.now());
    if (!retryAt || retryAt <= Date.now()) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);
  return <>
    {delay > 0 && <p role="status">Bạn có thể thử lại sau {delay} giây.</p>}
    <button type="button" className="auth-submit" disabled={delay > 0} onClick={() => void onRetry()}>{children}</button>
  </>;
}
