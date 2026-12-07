/**
 * BFF handler logic, dependency-injected so it can be exercised without the
 * extension runtime. main.ts wires the real tables/audit clients and the
 * production (refusing) sender.
 *
 * Nothing here holds a vendor credential: Algolia calls go through the
 * AuthenticatedSender seam (outbound.ts). The non-secret `app_id` request field is read by main.ts only to build the
 * application's host; it is never sent as a header or body (the platform places the application id from the credential).
 */

import { ALGOLIA_ERROR_CODE } from "./errors.ts";
import {
  validateIndexName,
  validateRecord,
  validateBatchSize,
  sanitiseQuery,
} from "./validate.ts";
import { effectiveSettings, type AlgoliaSettings } from "./settings.ts";
import {
  batchIndex,
  searchIndex,
  deleteObject,
  listIndices,
  refusingSender,
  type AuthenticatedSender,
} from "./outbound.ts";

export const SYNC_TABLE = "algolia_sync_state";
export const DEFAULT_BATCH_SIZE = effectiveSettings().sync_batch_size;

export type HandlerResponse = { status: number; body: unknown };

export interface HandlerDeps {
  tables: {
    upsert(
      table: string,
      row: Record<string, unknown>,
      opts: { conflictTarget: string[] },
    ): Promise<unknown>;
  };
  audit: { emit(event: string, payload: Record<string, unknown>): Promise<unknown> };
  sender?: AuthenticatedSender;
  /** Effective install settings; defaults to the spec defaults. Never read from the request body. */
  settings?: AlgoliaSettings;
}

type Body = Record<string, unknown> | null | undefined;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export async function handleBatch(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const indexName = validateIndexName(str(body?.["index_name"]));
  const rawRecords = Array.isArray(body?.["records"]) ? (body["records"] as Record<string, unknown>[]) : [];
  const settings = deps.settings ?? effectiveSettings();
  const maxBatchSize = settings.sync_batch_size;
  const auditEnabled = settings.audit_api_calls_enabled === true;

  validateBatchSize(rawRecords, maxBatchSize);
  for (const record of rawRecords) validateRecord(record);

  // Chunk into maxBatchSize slices
  const chunks: Record<string, unknown>[][] = [];
  for (let i = 0; i < rawRecords.length; i += maxBatchSize) {
    chunks.push(rawRecords.slice(i, i + maxBatchSize));
  }
  for (const chunk of chunks) {
    await batchIndex(indexName, chunk, sender);
  }

  // Update sync watermark
  await deps.tables.upsert(
    SYNC_TABLE,
    { id: indexName, last_sync_at: new Date().toISOString(), record_count: rawRecords.length },
    { conflictTarget: ["id"] },
  );

  if (auditEnabled) {
    await deps.audit.emit("extension.algolia-search.index.batch_synced", {
      index_name: indexName,
      record_count: rawRecords.length,
    });
  }

  return { status: 200, body: { ok: true, synced: rawRecords.length } };
}

export async function handleSearch(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const indexName = validateIndexName(str(body?.["index_name"]));
  const query = sanitiseQuery(str(body?.["query"]));
  const filters = typeof body?.["filters"] === "string" ? body["filters"].slice(0, 2048) : undefined;
  const hitsPerPage = typeof body?.["hits_per_page"] === "number" ? Math.min(body["hits_per_page"], 1000) : 20;
  const page = typeof body?.["page"] === "number" ? Math.max(0, body["page"]) : 0;

  const payload: Record<string, unknown> = { query, hitsPerPage, page };
  if (filters) payload["filters"] = filters;

  const result = await searchIndex(indexName, payload, sender);
  return { status: 200, body: result };
}

export async function handleDelete(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const indexName = validateIndexName(str(body?.["index_name"]));
  const objectId = str(body?.["object_id"]).trim();
  if (!objectId) {
    return { status: 400, body: { code: ALGOLIA_ERROR_CODE.BATCH_FAILED, message: "object_id is required." } };
  }
  const result = await deleteObject(indexName, objectId, sender);
  return { status: 200, body: result };
}

export async function handleList(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const result = await listIndices(deps.sender ?? refusingSender);
  return { status: 200, body: result };
}
