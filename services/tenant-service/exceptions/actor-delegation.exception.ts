/** Sanitized shared-contract error for delegated actor authorization only. */
export class ActorDelegationError extends Error {
  constructor(
    public errorCode: string,
    message: string,
    public status = 403,
    public fieldErrors: Record<string, string> = {}
  ) {
    super(message);
  }
}
