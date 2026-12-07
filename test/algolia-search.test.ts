import { describe, expect, test } from "bun:test";
import {
  validateIndexName,
  validateRecord,
  validateBatchSize,
  sanitiseQuery,
} from "../src/validate.ts";
import { AlgoliaExtensionError, ALGOLIA_ERROR_CODE } from "../src/errors.ts";

describe("validateIndexName", () => {
  test("accepts valid index names", () => {
    expect(validateIndexName("products")).toBe("products");
    expect(validateIndexName("my-index_v2")).toBe("my-index_v2");
  });

  test("trims whitespace", () => {
    expect(validateIndexName("  products  ")).toBe("products");
  });

  test("rejects names with injection chars", () => {
    expect(() => validateIndexName("products?foo=bar")).toThrow();
    expect(() => validateIndexName("my/index")).toThrow();
  });

  test("rejects empty string", () => {
    expect(() => validateIndexName("")).toThrow();
  });
});

describe("validateRecord", () => {
  test("passes for small records", () => {
    expect(() => validateRecord({ objectID: "x", name: "Test" })).not.toThrow();
  });

  test("throws RECORD_TOO_LARGE for records > 10 KB", () => {
    const bigRecord = { objectID: "big", body: "x".repeat(11 * 1024) };
    let err: AlgoliaExtensionError | null = null;
    try {
      validateRecord(bigRecord);
    } catch (e) {
      err = e as AlgoliaExtensionError;
    }
    expect(err?.code).toBe(ALGOLIA_ERROR_CODE.RECORD_TOO_LARGE);
  });
});

describe("validateBatchSize", () => {
  test("passes within limit", () => {
    expect(() => validateBatchSize(new Array(100), 1000)).not.toThrow();
  });

  test("throws when exceeding limit", () => {
    expect(() => validateBatchSize(new Array(1001), 1000)).toThrow(/max is 1000/);
  });
});

describe("sanitiseQuery", () => {
  test("trims whitespace", () => {
    expect(sanitiseQuery("  shoes  ")).toBe("shoes");
  });

  test("caps query at 512 chars", () => {
    const long = "a".repeat(600);
    expect(sanitiseQuery(long).length).toBe(512);
  });
});

describe("AlgoliaExtensionError", () => {
  test("sets code, httpStatus, and name", () => {
    const err = new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.ADMIN_KEY_INVALID, "bad key");
    expect(err.code).toBe("ALGOLIA_ADMIN_KEY_INVALID");
    expect(err.httpStatus).toBe(401);
    expect(err.name).toBe("AlgoliaExtensionError");
  });

  test("INDEX_NOT_FOUND maps to 404", () => {
    const err = new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.INDEX_NOT_FOUND, "not found");
    expect(err.httpStatus).toBe(404);
  });

  test("RECORD_TOO_LARGE maps to 413", () => {
    const err = new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.RECORD_TOO_LARGE, "too big");
    expect(err.httpStatus).toBe(413);
  });

  test("CREDENTIAL_BROKER_UNAVAILABLE maps to 503", () => {
    const err = new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE, "x");
    expect(err.code).toBe("ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE");
    expect(err.httpStatus).toBe(503);
  });
});
