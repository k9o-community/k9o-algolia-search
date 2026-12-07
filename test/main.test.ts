import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import * as main from "../src/main.ts";
import { install, configure, getSearchKey, uninstall, RETIRED_MESSAGE } from "../src/main.ts";
import { ALGOLIA_ERROR_CODE } from "../src/errors.ts";

describe("algolia-search manifest", () => {
  test("slug", () => {
    expect(manifest.slug).toBe("algolia-search");
  });

  test("declares no hooks and no webhookIngress", () => {
    const m = manifest as Record<string, unknown>;
    expect(m["hooks"]).toBeUndefined();
    expect(m["webhookIngress"]).toBeUndefined();
  });

  test("declares the algolia credential role (see test/credential-route.test.ts for the exact pins)", () => {
    expect((manifest as Record<string, unknown>)["requires"]).toHaveLength(1);
  });
});

describe("retired entry points", () => {
  test("install, configure and search-key refuse with the typed code whatever they are given", async () => {
    for (const fn of [install, configure, getSearchKey]) {
      for (const args of [[], [{ admin_api_key: "adm_secret_zzz", search_only_api_key: "srch_zzz" }], [{}, {}]]) {
        let err: unknown;
        try {
          await fn(...args);
        } catch (e) {
          err = e;
        }
        expect((err as { code?: string }).code).toBe(ALGOLIA_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE);
        expect((err as Error).message).toBe(RETIRED_MESSAGE);
        expect((err as Error).message).not.toContain("adm_secret_zzz");
      }
    }
  });

  test("uninstall is a harmless no-op", () => {
    expect(uninstall()).toBeUndefined();
  });

  test("main re-exports the outbound seam", () => {
    for (const k of ["batchIndex", "searchIndex", "deleteObject", "listIndices", "refusingSender", "ALGOLIA_SEARCH_API_ROLE"]) {
      expect((main as Record<string, unknown>)[k]).toBeDefined();
    }
  });
});

describe("no vendor-credential custody in src", () => {
  const srcDir = join(import.meta.dir, "..", "src");
  const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));

  test("src has files to check and no auth.ts", () => {
    expect(files).toContain("outbound.ts");
    expect(files).not.toContain("auth.ts");
  });

  test("no src file mentions kibo, client_secret, refresh_token, an authorization header or process.env (the route sender sends the plugin token to the platform's own route)", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      const needles = f === "route-sender.ts" ? [/kibo/i, /client_secret/i, /refresh_token/i, /process\.env/] : [/kibo/i, /client_secret/i, /refresh_token/i, /authorization/i, /process\.env/];
      for (const needle of needles) {
        if (needle.test(text)) offenders.push(`${f}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("outbound.ts neither imports the extension client nor calls fetch", () => {
    const text = readFileSync(join(srcDir, "outbound.ts"), "utf8");
    expect(text).not.toContain("@k9o/extension-runtime");
    expect(/\bfetch\s*\(/.test(text)).toBe(false);
  });

  test("no src file names the API-key header, and only route-sender.ts and validate.ts name a scheme or the application's host", () => {
    for (const f of files) {
      const code = readFileSync(join(srcDir, f), "utf8").replace(/"http:\/\/127\.0\.0\.1:0"/g, "").replace(/^\s*(\*|\/\/|\/\*).*$/gm, "");
      expect(/x-algolia-api-key/i.test(code)).toBe(false);
      if (f === "route-sender.ts" || f === "validate.ts") continue;
      expect(/algolia\.net/i.test(code)).toBe(false);
      expect(/https?:\/\//.test(code)).toBe(false);
    }
  });

  test("no src file keeps a search-only or admin key in module state", () => {
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      expect(/searchOnlyApiKey|adminKeyCipher|search_only_api_key\s*[:=]|admin_api_key\s*[:=]/.test(text)).toBe(false);
    }
  });
});

describe("no module-load client, and per-request wiring", () => {
  test("main.ts never builds a client at import (it needs no K9O_PLUGIN_TOKEN)", () => {
    const src = readFileSync(join(import.meta.dir, "..", "src", "main.ts"), "utf8");
    expect(src).not.toMatch(/createExtensionClient\s*\(/);
  });

  test("registerRoutes registers every route and builds a client from each request's dispatch context", async () => {
    const registered = new Map<string, (req: { body?: unknown }, ctx: { client: { tag: string } }) => Promise<unknown>>();
    const bff = { handle: (p: string, h: never) => void registered.set(p, h) };
    const built: string[] = [];
    main.registerRoutes(bff as never, (ctx) => {
      built.push((ctx as unknown as { client: { tag: string } }).client.tag);
      const rows = async () => ({ rows: [] });
      return { tables: { query: rows, insert: rows, upsert: rows, update: rows, delete: rows }, audit: { emit: async () => {} }, workflow: { trigger: async () => {} } } as never;
    });
    expect([...registered.keys()]).toEqual([...main.ROUTE_PATHS]);
    for (const tag of ["frame-1", "frame-2"]) {
      for (const h of registered.values()) await h({ body: {} }, { client: { tag } }).catch(() => undefined);
    }
    expect(built).toContain("frame-1");
    expect(built).toContain("frame-2");
  });

  test("the manifest names the host function and grants table read and write on its own tables", () => {
    const m = manifest as unknown as Record<string, any>;
    expect(m.surfaces.runtime_api.function).toBe("bff");
    expect(m.surfaces.background_logic.functions.map((f: { name: string; tier: string }) => [f.name, f.tier])).toEqual([["bff", "sandbox"]]);
    expect(m.permissions).toContainEqual({ domain: "tables", action: "read", qualifier: "_self" });
    expect(m.permissions).toContainEqual({ domain: "tables", action: "write", qualifier: "_self" });
  });
});
