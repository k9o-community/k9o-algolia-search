import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import { handleBatch, handleDelete, handleList, handleSearch, type HandlerDeps } from "../src/handlers.ts";
import { createRouteSender } from "../src/route-sender.ts";
import { ALGOLIA_SEARCH_API_ROLE } from "../src/outbound.ts";
import { registerRoutes } from "../src/main.ts";
import { algoliaOrigin, validateAppId } from "../src/validate.ts";

const m = manifest as unknown as Record<string, any>;

describe("algolia-search credential role and grants", () => {
  test("requires is exactly one vendor role on the algolia issuer, http_basic, the application's own host, no purpose", () => {
    expect(m.requires).toEqual([
      { role: "algolia-search-api", issuer: "algolia", shape: "http_basic", destination_hosts: ["{app}.algolia.net"] },
    ]);
    expect(m.requires[0]).not.toHaveProperty("purpose");
    expect(ALGOLIA_SEARCH_API_ROLE).toBe("algolia-search-api");
  });

  test("the egress grants are exactly one authenticated_send on that role, and no other egress grant", () => {
    const egress = m.permissions.filter((p: { domain: string }) => p.domain === "egress");
    expect(egress).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["algolia-search-api"] }]);
  });

  test("the full permission list is the egress grant and tables read/write on _self", () => {
    expect(m.permissions).toEqual([
      { domain: "egress", action: "authenticated_send", qualifier: ["algolia-search-api"] },
      { domain: "tables", action: "read", qualifier: "_self" },
      { domain: "tables", action: "write", qualifier: "_self" },
    ]);
  });

  test("one sandbox function `bff`, entry point src/background.ts, named as the runtime_api function", () => {
    expect(m.surfaces.runtime_api).toEqual({ function: "bff" });
    expect(m.surfaces.background_logic.functions.map((f: any) => [f.name, f.tier, f.entry_point])).toEqual([["bff", "sandbox", "src/background.ts"]]);
  });
});

describe("no request carries the application id or the key", () => {
  const ORIGIN = "https://acme1.algolia.net";
  /** The target the sender posted: it must be `url` on the pinned origin, never `path`. */
  const rel = (sent: Record<string, any>): string => {
    expect(sent).not.toHaveProperty("path");
    expect(sent.url.startsWith(ORIGIN + "/")).toBe(true);
    return sent.url.slice(ORIGIN.length);
  };
  const CTX = { baseUrl: "https://gw.example.test", projectSlug: "proj", extensionSlug: "algolia-search", pluginToken: "tok-plugin-abc" };
  function harness() {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
    const f = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 200, headers: {}, body: "{}" } }) };
    };
    const deps: HandlerDeps = {
      sender: createRouteSender(CTX, ORIGIN, f),
      tables: { async upsert() { return undefined; } },
      audit: { async emit() { return undefined; } },
    };
    return { deps, calls };
  }

  test("every operation goes to the credential route for the role; the forwarded request has no key in URL, header or body", async () => {
    const h = harness();
    // Hostile request fields: the handlers read none of them.
    const extra = { app_id: "ABCDEF1234", api_key: "k-secret-1", apiKey: "k-secret-2", "x-algolia-api-key": "k-secret-3" };
    await handleBatch({ ...extra, index_name: "prod", records: [{ objectID: "1" }] }, h.deps);
    await handleSearch({ ...extra, index_name: "prod", query: "x" }, h.deps);
    await handleDelete({ ...extra, index_name: "prod", object_id: "a" }, h.deps);
    await handleList({ ...extra }, h.deps);
    expect(h.calls).toHaveLength(4);
    for (const c of h.calls) {
      expect(c.url).toBe("https://gw.example.test/@proj/extensions/algolia-search/credentials/algolia-search-api/send");
      expect(c.init.headers).toEqual({ authorization: "Bearer tok-plugin-abc", "content-type": "application/json" });
      const sent = JSON.parse(c.init.body);
      expect(rel(sent).startsWith("/1/indexes")).toBe(true);
      expect(rel(sent).includes("?")).toBe(false);
      expect(Object.keys(sent.headers ?? {}).map((x) => x.toLowerCase())).toEqual(["content-type"]);
      const all = c.url + JSON.stringify(sent);
      expect(all).not.toMatch(/ABCDEF1234|k-secret|x-algolia|api[-_]?key/i);
    }
  });

  test("the source sends no application id or key: no X-Algolia header, and app_id is read only to build the host", () => {
    for (const f of ["outbound.ts", "handlers.ts", "background.ts", "route-sender.ts"]) {
      const src = readFileSync(join(import.meta.dir, "..", "src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(src).not.toMatch(/X-Algolia|app_id/i);
    }
  });
});

describe("the host comes from the validated app_id, and only the host", () => {
  const CTX = { baseUrl: "https://gw.example.test", projectSlug: "proj", extensionSlug: "algolia-search", pluginToken: "tok-plugin-abc" };
  function routes() {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
    const f = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 200, headers: {}, body: "{}" } }) };
    };
    const handlers = new Map<string, (req: { body?: unknown }, ctx: unknown) => Promise<unknown>>();
    registerRoutes(
      { handle: (p: string, h: never) => void handlers.set(p, h) } as never,
      () => ({ tables: { upsert: async () => undefined }, audit: { emit: async () => undefined } }) as never,
      (_ctx, appId) => createRouteSender(CTX, algoliaOrigin(appId), f),
    );
    return { handlers, calls };
  }

  test("app_id (lower-cased) builds https://<app>.algolia.net and is never sent as a header or in the body", async () => {
    const r = routes();
    await r.handlers.get("/index/list")!({ body: { app_id: "ABCDEF1234" } }, {});
    await r.handlers.get("/index/search")!({ body: { app_id: "AbcDef1234", index_name: "prod", query: "x" } }, {});
    expect(r.calls).toHaveLength(2);
    for (const c of r.calls) {
      const sent = JSON.parse(c.init.body);
      expect(sent).not.toHaveProperty("path");
      expect(sent.url.startsWith("https://abcdef1234.algolia.net/1/indexes")).toBe(true);
      expect(Object.keys(sent.headers ?? {}).map((x) => x.toLowerCase())).toEqual(["content-type"]);
      expect(c.init.headers).toEqual({ authorization: "Bearer tok-plugin-abc", "content-type": "application/json" });
      expect(JSON.stringify(sent.body ?? "")).not.toMatch(/abcdef1234/i);
      expect(JSON.stringify(sent.headers ?? {})).not.toMatch(/abcdef1234/i);
    }
  });

  test.each([undefined, "", 42, "evil.test/x", "a.b", "a-b", "a b", " abc ", "a/b", "a@b", "x".repeat(33), "https://evil.test", "app:443", "app\n"])("refuses app_id %j before any call", async (appId) => {
    const r = routes();
    await expect(r.handlers.get("/index/list")!({ body: { app_id: appId } }, {})).rejects.toMatchObject({ code: "ALGOLIA_INVALID_APP_ID" });
    expect(r.calls).toHaveLength(0);
  });

  test("validateAppId accepts 1 to 32 lower-case-able letters and digits", () => {
    expect(validateAppId("ABC123")).toBe("abc123");
    expect(validateAppId("a")).toBe("a");
    expect(validateAppId("x".repeat(32))).toBe("x".repeat(32));
    expect(algoliaOrigin("ABC123")).toBe("https://abc123.algolia.net");
  });
});
