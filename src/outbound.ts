/**
 * k9o-algolia-search: outbound Algolia REST operations behind the credential
 * seam.
 *
 * No code in this file reads, stores, decrypts or forwards a vendor
 * credential. Every request is handed to an injected `AuthenticatedSender`
 * which mirrors the platform oracle verb `authenticated_send(role, request)`:
 * the extension builds the canonical request (method, path-relative url,
 * non-secret headers, body); the platform attaches the API key inside its own
 * boundary, sends the request to the destination the install binds (derived
 * from the application id; never one the extension names) and returns only
 * the downstream response.
 *
 * That verb is not extension-callable yet, so the production default
 * (`refusingSender`) refuses every call with
 * ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE. It performs no network I/O.
 *
 * Operations: batchIndex (POST /1/indexes/{index}/batch), searchIndex
 * (POST /1/indexes/{index}/query), deleteObject
 * (DELETE /1/indexes/{index}/{objectID}), listIndices (GET /1/indexes).
 *
 * NOTE: the previous code chose between a read host (`-dsn`, optionally
 * `.eu`) and the write host and held an index region. The extension names no
 * host and holds no region now; the platform binding must route these paths.
 */

import { AlgoliaExtensionError, ALGOLIA_ERROR_CODE } from "./errors.ts";

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

/** Credential role the operator binds for Algolia calls (issuer `algolia`, shape http_basic: application id as username, API key as password). */
export const ALGOLIA_SEARCH_API_ROLE = "algolia-search-api";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target (e.g. `/1/indexes`). The destination host is
   * bound by the install; a sender must ignore any host.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}

/** Production default: refuses until the platform verb exists. */
export const refusingSender: AuthenticatedSender = {
  async send(): Promise<SenderResponse> {
    throw new AlgoliaExtensionError(
      ALGOLIA_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE,
      "Algolia calls require the platform's authenticated-send verb, which is not available yet. " +
        "No request was made.",
    );
  },
};

// ---------------------------------------------------------------------------
// Request helper
// ---------------------------------------------------------------------------

async function callAlgolia(
  sender: AuthenticatedSender,
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
): Promise<unknown> {
  // The platform places the application id and the API key (`X-Algolia-Application-Id`, `X-Algolia-API-Key`) from the
  // credential bound to the role; this code sends neither, and names no host.
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const request: SenderRequest = { method, url: path, headers };
  if (body !== undefined) request.body = JSON.stringify(body);

  const res = await sender.send(ALGOLIA_SEARCH_API_ROLE, request);

  if (res.status === 401) throw new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.ADMIN_KEY_INVALID, "Algolia admin API key rejected.");
  if (res.status === 404) throw new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.INDEX_NOT_FOUND, "Algolia index not found.");
  if (res.status === 429) throw new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.API_RATE_LIMITED, "Algolia API rate limit hit.");
  if (res.status === 413) throw new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.RECORD_TOO_LARGE, "Algolia record size limit exceeded.");
  if (res.status < 200 || res.status >= 300) {
    throw new AlgoliaExtensionError(
      ALGOLIA_ERROR_CODE.BATCH_FAILED,
      `Algolia error ${res.status}: ${res.body || "(no body)"}`,
    );
  }

  try {
    return JSON.parse(res.body);
  } catch {
    throw new AlgoliaExtensionError(
      ALGOLIA_ERROR_CODE.UPSTREAM_ERROR,
      `Algolia returned a non-JSON response at ${method} ${path}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Operations (inputs are validated by the caller: see validate.ts)
// ---------------------------------------------------------------------------

/** POST /1/indexes/{index}/batch with `addObject` requests. */
export async function batchIndex(
  indexName: string,
  records: readonly Record<string, unknown>[],
  sender: AuthenticatedSender = refusingSender,
): Promise<unknown> {
  const requests = records.map((r) => ({ action: "addObject", body: r }));
  return callAlgolia(
    sender,
    "POST",
    `/1/indexes/${encodeURIComponent(indexName)}/batch`,
    { requests },
  );
}

/** POST /1/indexes/{index}/query. */
export async function searchIndex(
  indexName: string,
  payload: Record<string, unknown>,
  sender: AuthenticatedSender = refusingSender,
): Promise<unknown> {
  return callAlgolia(
    sender,
    "POST",
    `/1/indexes/${encodeURIComponent(indexName)}/query`,
    payload,
  );
}

/** DELETE /1/indexes/{index}/{objectID}. */
export async function deleteObject(
  indexName: string,
  objectId: string,
  sender: AuthenticatedSender = refusingSender,
): Promise<unknown> {
  return callAlgolia(
    sender,
    "DELETE",
    `/1/indexes/${encodeURIComponent(indexName)}/${encodeURIComponent(objectId)}`,
  );
}

/** GET /1/indexes. */
export async function listIndices(
  sender: AuthenticatedSender = refusingSender,
): Promise<unknown> {
  return callAlgolia(sender, "GET", "/1/indexes");
}
