import { describe, expect, test } from "bun:test";
import { createRouteSender } from "../src/route-sender.ts";
import { listIndices, ALGOLIA_SEARCH_API_ROLE } from "../src/outbound.ts";

const ORIGIN = "https://acme1.algolia.net";
const CTX = { baseUrl: "https://gw.example.test", projectSlug: "proj", extensionSlug: "algolia-search", pluginToken: "tok-plugin-abc" };
type Init = { method: string; headers: Record<string, string>; body: string };
function fakeFetch(reply: { ok?: boolean; status?: number; body: unknown }) {
  const calls: { url: string; init: Init }[] = [];
  const f = async (url: string, init: Init) => {
    calls.push({ url, init });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, text: async () => (typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body)) };
  };
  return { f, calls };
}

describe("createRouteSender", () => {
  test("posts the absolute url on the pinned origin to the credential route with the plugin token and decodes a base64 reply", async () => {
    const { f, calls } = fakeFetch({ body: { data: { status: 200, headers: {}, body: Buffer.from('{"items":[]}').toString("base64"), bodyEncoding: "base64" } } });
    expect(await listIndices(createRouteSender(CTX, ORIGIN, f))).toEqual({ items: [] });
    expect(calls[0]!.url).toBe(`https://gw.example.test/@proj/extensions/algolia-search/credentials/${ALGOLIA_SEARCH_API_ROLE}/send`);
    expect(calls[0]!.init.headers.authorization).toBe("Bearer tok-plugin-abc");
    expect(JSON.parse(calls[0]!.init.body)).toMatchObject({ method: "GET", url: `${ORIGIN}/1/indexes` });
  });

  test.each(["https://evil.test/1/indexes", "//evil.test/x", "1/indexes", "/a/../b", "/a\\b", ""])("refuses target %j before any call", async (target) => {
    const { f, calls } = fakeFetch({ body: {} });
    await expect(createRouteSender(CTX, ORIGIN, f).send(ALGOLIA_SEARCH_API_ROLE, { method: "GET", url: target })).rejects.toMatchObject({ code: "ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE" });
    expect(calls).toHaveLength(0);
  });

  test("a platform refusal carries its status and code only, not its message", async () => {
    const { f } = fakeFetch({ ok: false, status: 403, body: { error: { code: "K9O_DESTINATION_REFUSED", message: "leaks tok-plugin-abc" } } });
    const err = await createRouteSender(CTX, ORIGIN, f).send(ALGOLIA_SEARCH_API_ROLE, { method: "GET", url: "/1/indexes" }).catch((e) => e);
    expect(err.code).toBe("ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE");
    expect(err.details).toEqual({ platformStatus: 403, platformCode: "K9O_DESTINATION_REFUSED" });
    expect(JSON.stringify(err.details) + err.message).not.toContain("tok-plugin-abc");
  });

  test("refuses an origin with a port, a path or a non-https scheme", () => {
    for (const o of [ORIGIN + ":8443", ORIGIN + "/v1", ORIGIN.replace("https", "http"), "evil.test"]) {
      expect(() => createRouteSender(CTX, o)).toThrow();
    }
  });
});
