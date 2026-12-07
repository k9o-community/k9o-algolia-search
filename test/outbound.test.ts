import { describe, expect, test } from "bun:test";
import {
  batchIndex,
  searchIndex,
  deleteObject,
  listIndices,
  refusingSender,
  ALGOLIA_SEARCH_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "../src/outbound.ts";
import { AlgoliaExtensionError } from "../src/errors.ts";

type Call = { role: string; request: SenderRequest };

function fakeSender(res: Partial<SenderResponse> = {}): { sender: AuthenticatedSender; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    sender: {
      async send(role, request) {
        calls.push({ role, request });
        return { status: 200, headers: {}, body: "{}", ...res };
      },
    },
  };
}

async function failure(p: Promise<unknown>): Promise<AlgoliaExtensionError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AlgoliaExtensionError);
    return e as AlgoliaExtensionError;
  }
  throw new Error("expected rejection");
}

function expectNoSecretHeader(r: SenderRequest) {
  expect(r.url.includes("://")).toBe(false);
  const names = Object.keys(r.headers ?? {}).map((h) => h.toLowerCase());
  expect(names).not.toContain("authorization");
  expect(names).not.toContain("x-algolia-api-key");
  expect(names).not.toContain("x-algolia-application-id");
  expect(names.some((n) => n.includes("api-key") || n.includes("signature"))).toBe(false);
}

describe("request shape", () => {
  test("role is algolia-search-api", () => {
    expect(ALGOLIA_SEARCH_API_ROLE).toBe("algolia-search-api");
  });

  test("batchIndex: POST /1/indexes/{index}/batch with addObject requests", async () => {
    const { sender, calls } = fakeSender({ body: '{"taskID":7}' });
    const out = await batchIndex("my idx", [{ objectID: "a", n: 1 }, { objectID: "b" }], sender);
    expect(out).toEqual({ taskID: 7 });
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.role).toBe("algolia-search-api");
    expect(c.request.method).toBe("POST");
    expect(c.request.url).toBe("/1/indexes/my%20idx/batch");
    expect(c.request.headers).toEqual({ "Content-Type": "application/json" });
    expectNoSecretHeader(c.request);
    expect(JSON.parse(c.request.body!)).toEqual({
      requests: [
        { action: "addObject", body: { objectID: "a", n: 1 } },
        { action: "addObject", body: { objectID: "b" } },
      ],
    });
  });

  test("searchIndex: POST /1/indexes/{index}/query with the payload", async () => {
    const { sender, calls } = fakeSender({ body: '{"hits":[]}' });
    const out = await searchIndex("my idx", { query: "q", hitsPerPage: 5, page: 1 }, sender);
    expect(out).toEqual({ hits: [] });
    const r = calls[0]!.request;
    expect(r.method).toBe("POST");
    expect(r.url).toBe("/1/indexes/my%20idx/query");
    expectNoSecretHeader(r);
    expect(JSON.parse(r.body!)).toEqual({ query: "q", hitsPerPage: 5, page: 1 });
  });

  test("deleteObject: DELETE /1/indexes/{index}/{objectID}, no body", async () => {
    const { sender, calls } = fakeSender({ body: '{"taskID":9}' });
    await deleteObject("products", "a/b c", sender);
    const r = calls[0]!.request;
    expect(r.method).toBe("DELETE");
    expect(r.url).toBe("/1/indexes/products/a%2Fb%20c");
    expect("body" in r).toBe(false);
    expectNoSecretHeader(r);
  });

  test("listIndices: GET /1/indexes, no body", async () => {
    const { sender, calls } = fakeSender({ body: '{"items":[]}' });
    await listIndices(sender);
    const r = calls[0]!.request;
    expect(r.method).toBe("GET");
    expect(r.url).toBe("/1/indexes");
    expect("body" in r).toBe(false);
    expect(r.headers).toEqual({ "Content-Type": "application/json" });
    expectNoSecretHeader(r);
  });
});

describe("error mapping", () => {
  const run = (res: Partial<SenderResponse>) => listIndices(fakeSender(res).sender);

  test("401 -> ADMIN_KEY_INVALID, 404 -> INDEX_NOT_FOUND, 429 -> API_RATE_LIMITED, 413 -> RECORD_TOO_LARGE", async () => {
    expect((await failure(run({ status: 401 }))).code).toBe("ALGOLIA_ADMIN_KEY_INVALID");
    expect((await failure(run({ status: 404 }))).code).toBe("ALGOLIA_INDEX_NOT_FOUND");
    expect((await failure(run({ status: 429 }))).code).toBe("ALGOLIA_API_RATE_LIMITED");
    expect((await failure(run({ status: 413 }))).code).toBe("ALGOLIA_RECORD_TOO_LARGE");
  });

  test("other non-2xx -> BATCH_FAILED with legacy message", async () => {
    const e = await failure(run({ status: 500, body: "boom" }));
    expect(e.code).toBe("ALGOLIA_BATCH_FAILED");
    expect(e.message).toBe("Algolia error 500: boom");
    expect((await failure(run({ status: 403, body: "" }))).message).toBe("Algolia error 403: (no body)");
    expect((await failure(run({ status: 199, body: "x" }))).code).toBe("ALGOLIA_BATCH_FAILED");
    expect((await failure(run({ status: 300, body: "x" }))).code).toBe("ALGOLIA_BATCH_FAILED");
  });

  test("non-JSON 2xx -> UPSTREAM_ERROR", async () => {
    expect((await failure(run({ status: 200, body: "<html>" }))).code).toBe("ALGOLIA_UPSTREAM_ERROR");
    expect((await failure(run({ status: 200, body: "" }))).code).toBe("ALGOLIA_UPSTREAM_ERROR");
  });
});

describe("refusingSender (production default)", () => {
  test("every operation rejects with ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE and makes no fetch", async () => {
    const realFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    try {
      const direct = await failure(refusingSender.send(ALGOLIA_SEARCH_API_ROLE, { method: "GET", url: "/1/indexes" }));
      expect(direct.code).toBe("ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE");
      expect(direct.message).toContain("authenticated-send");
      for (const c of [
        batchIndex("i", [{ objectID: "a" }]),
        searchIndex("i", { query: "q" }),
        deleteObject("i", "a"),
        listIndices(),
        listIndices(refusingSender),
      ]) {
        expect((await failure(c)).code).toBe("ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE");
      }
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
