import { describe, expect, test } from "bun:test";
import {
  handleBatch,
  handleSearch,
  handleDelete,
  handleList,
  type HandlerDeps,
} from "../src/handlers.ts";
import { effectiveSettings } from "../src/settings.ts";
import type { AuthenticatedSender, SenderRequest, SenderResponse } from "../src/outbound.ts";

function harness(res: Partial<SenderResponse> = {}) {
  const sent: SenderRequest[] = [];
  const upserts: { table: string; row: Record<string, unknown> }[] = [];
  const events: { e: string; p: Record<string, unknown> }[] = [];
  const sender: AuthenticatedSender = {
    async send(_role, request) {
      sent.push(request);
      return { status: 200, headers: {}, body: "{}", ...res };
    },
  };
  const deps: HandlerDeps = {
    sender,
    tables: {
      async upsert(table, row) {
        upserts.push({ table, row });
        return undefined;
      },
    },
    audit: {
      async emit(e, p) {
        events.push({ e, p });
        return undefined;
      },
    },
  };
  return { deps, sent, upserts, events };
}

describe("handleBatch", () => {
  test("sends records in one batch call, upserts the watermark, audits when enabled", async () => {
    const h = harness();
    const records = [{ objectID: "1" }, { objectID: "2" }, { objectID: "3" }];
    const out = await handleBatch(
      { index_name: "prod", records },
      { ...h.deps, settings: { audit_api_calls_enabled: true, sync_batch_size: 3 } },
    );
    expect(out).toEqual({ status: 200, body: { ok: true, synced: 3 } });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.method).toBe("POST");
    expect(h.sent[0]!.url).toBe("/1/indexes/prod/batch");
    expect(JSON.parse(h.sent[0]!.body!).requests).toHaveLength(3);
    expect(h.upserts).toHaveLength(1);
    expect(h.upserts[0]!.table).toBe("algolia_sync_state");
    expect(h.upserts[0]!.row["id"]).toBe("prod");
    expect(h.upserts[0]!.row["record_count"]).toBe(3);
    expect(h.events.map((x) => x.e)).toEqual(["extension.algolia-search.index.batch_synced"]);
    expect(h.events[0]!.p).toEqual({ index_name: "prod", record_count: 3 });
  });

  test("no audit when disabled; oversize batch, bad index and bad record make no call", async () => {
    const h = harness();
    await handleBatch({ index_name: "prod", records: [{ objectID: "1" }] }, h.deps);
    expect(h.events).toHaveLength(0);

    const h2 = harness();
    await expect(
      handleBatch(
        { index_name: "prod", records: [{}, {}, {}] },
        { ...h2.deps, settings: { audit_api_calls_enabled: false, sync_batch_size: 2 } },
      ),
    ).rejects.toThrow(/max is 2/);
    await expect(handleBatch({ index_name: "a/b", records: [] }, h2.deps)).rejects.toThrow();
    await expect(
      handleBatch({ index_name: "prod", records: [{ objectID: "x", b: "y".repeat(11 * 1024) }] }, h2.deps),
    ).rejects.toMatchObject({ code: "ALGOLIA_RECORD_TOO_LARGE" });
    expect(h2.sent).toHaveLength(0);
    expect(h2.upserts).toHaveLength(0);
  });

  test("an app_id or api_key field in the request is read by nothing: no request carries it", async () => {
    const h = harness();
    await handleBatch({ app_id: "ABCDEF1234", api_key: "k-secret", index_name: "prod", records: [{ objectID: "1" }] }, h.deps);
    expect(h.sent).toHaveLength(1);
    expect(JSON.stringify(h.sent)).not.toMatch(/ABCDEF1234|k-secret/);
  });
});

describe("handleSearch", () => {
  test("sanitises query, caps hits_per_page, clamps page, truncates filters", async () => {
    const h = harness({ body: '{"hits":[1]}' });
    const out = await handleSearch(
      {
        index_name: "prod",
        query: "  shoes  ",
        hits_per_page: 5000,
        page: -3,
        filters: "f".repeat(3000),
      },
      h.deps,
    );
    expect(out).toEqual({ status: 200, body: { hits: [1] } });
    expect(h.sent[0]!.method).toBe("POST");
    expect(h.sent[0]!.url).toBe("/1/indexes/prod/query");
    const body = JSON.parse(h.sent[0]!.body!);
    expect(body.query).toBe("shoes");
    expect(body.hitsPerPage).toBe(1000);
    expect(body.page).toBe(0);
    expect(body.filters.length).toBe(2048);
  });

  test("defaults: hitsPerPage 20, page 0, no filters key", async () => {
    const h = harness();
    await handleSearch({ index_name: "prod", query: "x" }, h.deps);
    expect(JSON.parse(h.sent[0]!.body!)).toEqual({ query: "x", hitsPerPage: 20, page: 0 });
  });
});

describe("handleDelete and handleList", () => {
  test("delete requires object_id (400, no call)", async () => {
    const h = harness();
    const out = await handleDelete({ index_name: "prod", object_id: "  " }, h.deps);
    expect(out.status).toBe(400);
    expect(h.sent).toHaveLength(0);
  });

  test("delete sends DELETE", async () => {
    const h = harness({ body: '{"taskID":1}' });
    const out = await handleDelete({ index_name: "prod", object_id: "a" }, h.deps);
    expect(out).toEqual({ status: 200, body: { taskID: 1 } });
    expect(h.sent[0]!.method).toBe("DELETE");
    expect(h.sent[0]!.url).toBe("/1/indexes/prod/a");
  });

  test("list sends GET /1/indexes", async () => {
    const h = harness({ body: '{"items":[]}' });
    const out = await handleList({}, h.deps);
    expect(out).toEqual({ status: 200, body: { items: [] } });
    expect(h.sent[0]!.method).toBe("GET");
    expect(h.sent[0]!.url).toBe("/1/indexes");
  });
});

describe("default sender refuses", () => {
  test("handlers without an injected sender reject with the typed code and touch nothing", async () => {
    const h = harness();
    const deps: HandlerDeps = { tables: h.deps.tables, audit: h.deps.audit };
    for (const p of [
      () => handleBatch({ index_name: "prod", records: [{ objectID: "1" }] }, deps),
      () => handleSearch({ index_name: "prod", query: "x" }, deps),
      () => handleDelete({ index_name: "prod", object_id: "a" }, deps),
      () => handleList({}, deps),
    ]) {
      await expect(p()).rejects.toMatchObject({ code: "ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE" });
    }
    expect(h.upserts).toHaveLength(0);
    expect(h.events).toHaveLength(0);
  });
});

// Documented feature-flag defaults.
describe("settings are never read from the request body", () => {
  test("effective defaults equal the spec defaults", () => {
    expect(effectiveSettings()).toEqual({ audit_api_calls_enabled: false, sync_batch_size: 1000 });
  });

  test("audit_api_calls_enabled: true in the body does not turn audit on", async () => {
    const h = harness();
    await handleBatch(
      { index_name: "prod", records: [{ objectID: "1" }], audit_api_calls_enabled: true },
      h.deps,
    );
    expect(h.events).toHaveLength(0);
  });

  test("audit_api_calls_enabled: false in the body does not turn an enabled install off", async () => {
    const h = harness();
    await handleBatch(
      { index_name: "prod", records: [{ objectID: "1" }], audit_api_calls_enabled: false },
      { ...h.deps, settings: { audit_api_calls_enabled: true, sync_batch_size: 1000 } },
    );
    expect(h.events).toHaveLength(1);
  });

  test("sync_batch_size in the body changes nothing (no tightening, no widening)", async () => {
    const h = harness();
    const records = [{ objectID: "1" }, { objectID: "2" }, { objectID: "3" }];
    await handleBatch({ index_name: "prod", records, sync_batch_size: 1 }, h.deps);
    expect(h.sent).toHaveLength(1); // default 1000 -> one call, not three
    const h2 = harness();
    await expect(
      handleBatch(
        { index_name: "prod", records: [{}, {}, {}], sync_batch_size: 10 },
        { ...h2.deps, settings: { audit_api_calls_enabled: false, sync_batch_size: 2 } },
      ),
    ).rejects.toThrow(/max is 2/);
  });
});
