import { Button } from "../../../shared/ui/Primitives";
import { RetryAction } from "../../auth/components/RetryAction";
import type { VersionErrorPresentation } from "../model/validation";

interface VersionErrorBannerProps {
  error: VersionErrorPresentation;
  onRetry?: () => void;
  onRefreshVersions?: () => void;
  retryLabel?: string;
}

export function VersionErrorBanner({
  error,
  onRetry,
  onRefreshVersions,
  retryLabel = "Thử lại",
}: VersionErrorBannerProps) {
  const fields = error.fieldErrors ? Object.entries(error.fieldErrors) : [];
  return (
    <div className="live-notice" role="alert">
      <p>{error.message}</p>
      {fields.length > 0 && (
        <ul className="doc-versions-field-errors">
          {fields.map(([field, detail]) => (
            <li key={field}>
              <strong>{field}:</strong> {detail}
            </li>
          ))}
        </ul>
      )}
      <div className="doc-versions-actions">
        {error.refreshVersions && onRefreshVersions && (
          <Button type="button" onClick={onRefreshVersions}>
            Tải lại phiên bản mới nhất
          </Button>
        )}
        {!error.revalidateSession && !error.featureDisabled && onRetry && (
          <RetryAction retryAt={error.retryAt} onRetry={() => Promise.resolve(onRetry())}>
            {retryLabel}
          </RetryAction>
        )}
      </div>
    </div>
  );
}
