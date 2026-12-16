import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const approvedBase = "c33e144b3dcb774f07dba9dcfc4e882692212a61";
const recoveryCandidate = "7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b";
const recoveryFiles = new Set([
  "services/document-service/src/main/java/com/linh/document/services/extraction/impl/ExtractionReservationService.java",
  "services/document-service/src/test/java/com/linh/document/services/extraction/impl/ExtractionReservationServiceTest.java",
  "services/document-service/src/main/java/com/linh/document/services/extraction/impl/PreparedAttemptService.java",
  "services/document-service/src/main/java/com/linh/document/services/extraction/impl/PreparedRecoveryScheduler.java",
  "services/document-service/src/main/java/com/linh/document/services/queue/impl/PendingExtractionRecovery.java",
  "services/document-service/src/test/java/com/linh/document/services/extraction/impl/PreparedRecoverySchedulerTest.java",
  "services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisExtractionWorkerTest.java",
  "services/document-service/src/test/java/com/linh/document/services/extraction/impl/PreparedRecoverySchedulerIntegrationTest.java",
  "services/document-service/src/test/java/com/linh/document/services/queue/impl/AutomaticStorageRetryIntegrationTest.java",
  "services/document-service/src/test/java/com/linh/document/services/queue/impl/WorkerRestartProbe.java",
]);
const approvedCandidate = "cf608f15a05140944c885a25bb0d1083b2d73258";

/** Check whether a changed file exactly matches the reviewed D03/P06 checkpoint. */
export function isApprovedIntegrationFile(file, gitStatus = (args) => {
  const result = spawnSync("git", args, { encoding: "utf8", windowsHide: true });
  return result.error ? null : result.status;
}) {
  if (!file || file.startsWith("/") || file.includes("\\") || file.split("/").some((part) => !part || part === "." || part === ".."))
    return false;
  const pathspec = ":(literal)" + file;
  // The P1 exception is restricted to the reviewed recovery checkpoint and exact paths.
  const recoveryApproved = recoveryFiles.has(file) &&
    gitStatus(["merge-base", "--is-ancestor", approvedCandidate, recoveryCandidate]) === 0 &&
    gitStatus(["merge-base", "--is-ancestor", recoveryCandidate, "HEAD"]) === 0 &&
    gitStatus(["diff", "--no-renames", "--quiet", recoveryCandidate, "HEAD", "--", pathspec]) === 0;
  return gitStatus(["merge-base", "--is-ancestor", approvedBase, "origin/main"]) === 0 &&
    gitStatus(["merge-base", "--is-ancestor", "origin/main", approvedBase]) === 0 &&
    gitStatus(["merge-base", "--is-ancestor", approvedCandidate, "HEAD"]) === 0 &&
    gitStatus(["diff", "--no-renames", "--quiet", approvedBase, approvedCandidate, "--", pathspec]) === 1 &&
    (gitStatus(["diff", "--no-renames", "--quiet", approvedCandidate, "HEAD", "--", pathspec]) === 0 || recoveryApproved);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = isApprovedIntegrationFile(process.argv[2]) ? 0 : 1;
