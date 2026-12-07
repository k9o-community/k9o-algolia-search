/**
 * ALGOLIA_* extension-typed-binding error codes per spec.
 * Rule 1: extension namespace only, not the platform's own error namespace.
 * Rule 2: SCREAMING_SNAKE slug prefix (ALGOLIA_*).
 *
 * Platform errors (K9O_UNAUTHORIZED, K9O_FORBIDDEN, K9O_BFF_INTERNAL_ERROR)
 * are substrate-emitted and NOT redeclared here.
 */

export const ALGOLIA_ERROR_CODE = {
  /** Algolia rejected the admin API key. */
  ADMIN_KEY_INVALID: "ALGOLIA_ADMIN_KEY_INVALID",

  /** Algolia API rate limit hit. */
  API_RATE_LIMITED: "ALGOLIA_API_RATE_LIMITED",

  /** Target index does not exist in the Algolia app. */
  INDEX_NOT_FOUND: "ALGOLIA_INDEX_NOT_FOUND",

  /** A record payload exceeds Algolia's 10 KB per-record limit. */
  RECORD_TOO_LARGE: "ALGOLIA_RECORD_TOO_LARGE",

  /** Algolia batch operation rejected (partial failure details in error body). */
  BATCH_FAILED: "ALGOLIA_BATCH_FAILED",

  /** A request is missing or has a malformed non-secret application id. */
  INVALID_APP_ID: "ALGOLIA_INVALID_APP_ID",

  /** Algolia answered 2xx with a body that is not a JSON value. */
  UPSTREAM_ERROR: "ALGOLIA_UPSTREAM_ERROR",

  /**
   * The platform's authenticated-send verb is not extension-callable yet, so
   * every Algolia call (and every credential-handling entry point) refuses.
   */
  CREDENTIAL_BROKER_UNAVAILABLE: "ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE",
} as const;

export type AlgoliaErrorCode = (typeof ALGOLIA_ERROR_CODE)[keyof typeof ALGOLIA_ERROR_CODE];

export const ALGOLIA_ERROR_HTTP_STATUS: Record<AlgoliaErrorCode, number> = {
  ALGOLIA_ADMIN_KEY_INVALID: 401,
  ALGOLIA_API_RATE_LIMITED: 429,
  ALGOLIA_INDEX_NOT_FOUND: 404,
  ALGOLIA_RECORD_TOO_LARGE: 413,
  ALGOLIA_BATCH_FAILED: 422,
  ALGOLIA_INVALID_APP_ID: 400,
  ALGOLIA_UPSTREAM_ERROR: 502,
  ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE: 503,
};

export class AlgoliaExtensionError extends Error {
  readonly code: AlgoliaErrorCode;
  readonly httpStatus: number;
  /** The platform's status and code on a refused authenticated send; never a message or a request value. */
  readonly details?: Record<string, unknown>;
  constructor(code: AlgoliaErrorCode, message: string, options?: { cause?: unknown; details?: Record<string, unknown> }) {
    super(message, { cause: options?.cause });
    this.name = "AlgoliaExtensionError";
    this.code = code;
    this.httpStatus = ALGOLIA_ERROR_HTTP_STATUS[code];
    if (options?.details !== undefined) this.details = options.details;
  }
}
