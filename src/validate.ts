/**
 * Input validation / sanitisation for algolia-search.
 * Anti-injection: validate user-provided strings before use.
 */

import { AlgoliaExtensionError, ALGOLIA_ERROR_CODE } from "./errors.ts";

const MAX_RECORD_BYTES = 10 * 1024; // 10 KB Algolia per-record limit

/** Index names: Algolia allows letters, digits, underscores, hyphens. */
const INDEX_NAME_RE = /^[a-zA-Z0-9_-]{1,100}$/;

export function validateIndexName(name: string): string {
  const trimmed = name.trim();
  if (!INDEX_NAME_RE.test(trimmed)) {
    throw new Error(`algolia-search: invalid index name "${trimmed}"`);
  }
  return trimmed;
}

export function validateRecord(record: Record<string, unknown>): void {
  const size = new TextEncoder().encode(JSON.stringify(record)).byteLength;
  if (size > MAX_RECORD_BYTES) {
    const id = String(record["objectID"] ?? "(no objectID)");
    throw new AlgoliaExtensionError(
      ALGOLIA_ERROR_CODE.RECORD_TOO_LARGE,
      `Record "${id}" is ${size} bytes — exceeds Algolia's 10 KB per-record limit.`,
    );
  }
}

export function validateBatchSize(records: unknown[], maxSize: number): void {
  if (records.length > maxSize) {
    throw new Error(
      `algolia-search: batch has ${records.length} records; max is ${maxSize} per call.`,
    );
  }
}

/** Search query: trim and cap length to prevent oversized payloads. */
export function sanitiseQuery(query: string): string {
  return query.trim().slice(0, 512);
}

/** The application id is the first label of the application's own host. Same shape the platform's issuer registry accepts. */
const APP_ID_RE = /^[a-z0-9]{1,32}$/;

/**
 * Validate the non-secret application id and lower-case it. It is used ONLY to build the destination host
 * (`https://{app}.algolia.net`); it is never sent as a header or body (the platform places `X-Algolia-Application-Id` from the
 * credential's username and refuses a username that is not the host label).
 */
export function validateAppId(value: unknown): string {
  const id = typeof value === "string" ? value.toLowerCase() : "";
  if (!APP_ID_RE.test(id)) {
    throw new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.INVALID_APP_ID, "app_id must be the Algolia application id: 1 to 32 letters or digits.");
  }
  return id;
}

/** The application's own host origin. */
export function algoliaOrigin(appId: string): string {
  return `https://${validateAppId(appId)}.algolia.net`;
}
