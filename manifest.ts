/**
 * k9o-algolia-search: managed search Circuit connector.
 *
 * Batch indexing, single-record delete, index listing and search for
 * Pathmaker. WASM runtime. Schema-owning.
 *
 * CREDENTIAL CUSTODY: this package holds no vendor credential (no admin key, no
 * search-only key, no application id), at install, at rest or at use. `requires` declares the role `algolia-search-api`
 * (issuer `algolia`, shape `http_basic`): the application id is the username and the API key the password. The platform places
 * both as `X-Algolia-Application-Id` and `X-Algolia-API-Key` from its issuer registry (placement `header_pair`), binds the
 * destination host `{app}.algolia.net` (CORE refuses an application id that is not the bound host's label) and sends the
 * request; the extension sends an absolute https `url` on that host (src/route-sender.ts, built per request in src/background.ts) whose
 * host label comes from the non-secret `app_id` request field (validated against ^[a-z0-9]{1,32}$, lower-cased, used only to build
 * the host). No header or body carries the application id or the key. Operations (batchIndex, searchIndex, deleteObject, listIndices) all
 * send under this role. The binding pins one host, so one install talks to the application's `{app}.algolia.net` host
 * (the `-dsn` read host and the `algolianet.com` retry hosts are not used).
 *
 * LAUNCH SCOPE: ships WITHOUT `hooks`. The routes are served by the sandbox function `bff` (src/background.ts), named as
 * runtime_api.function.
 *
 * Schema (k9o_<proj_id>_ext_algolia_search):
 *   - algolia_sync_state: watermark + last-synced-at + error counters per index
 */

import type { Manifest, Permission, FeatureFlagDeclaration } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

type SecretsPermission = {
  readonly resource: "secrets";
  readonly action: "read";
  readonly qualifier: string;
};

type ExtendedPermission = Permission | SecretsPermission;

type AlgoliaManifest = Omit<Manifest, "permissions"> & {
  readonly permissions: readonly ExtendedPermission[];
  readonly feature_flags?: readonly FeatureFlagDeclaration[];
};

export const manifest: AlgoliaManifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "algolia-search",
  name: "Algolia Search",
  version: "1.2.0",

  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },

  description:
    "Algolia Search: sync Kilimanjaro collections to Algolia indices with batch indexing, typo-tolerance, and faceted search for Pathmaker workflows.",

  permissions: [
    { domain: "egress", action: "authenticated_send", qualifier: ["algolia-search-api"] },
    { domain: "tables", action: "read", qualifier: "_self" },
    { domain: "tables", action: "write", qualifier: "_self" },
  ],

  requires: [
    {
      role: "algolia-search-api",
      issuer: "algolia",
      shape: "http_basic",
      destination_hosts: ["{app}.algolia.net"],
    },
  ],

  surfaces: {
    console: null,
    runtime_api: { function: "bff" },
    background_logic: {
      runtime_tier: "wasm",
      functions: [
        {
          name: "bff",
          runtime: "bun",
          tier: "sandbox",
          entry_point: "src/background.ts",
          description: "Serves the index, search and search-key routes and their tables.",
        },
      ],
    },
  },

  schema: {
    tables: ["algolia_sync_state"],
    migrations: "./migrations/",
  },
  personal_data: [
    { table: "algolia_sync_state", no_personal_data: true },
  ],

  feature_flags: [
    {
      key: "audit_api_calls_enabled",
      default: false,
      description: "Emit `extension.algolia-search.index.batch_synced` audit events per batch.",
      scope: "project",
    },
    {
      key: "auto_sync_on_write",
      default: true,
      description: "Trigger incremental index sync on collection record write via Pathmaker.",
      scope: "project",
    },
  ] satisfies readonly FeatureFlagDeclaration[],

  attribution: {
    built_by: "kilimanjaro",
    function_category: "content-search-storage",
  },

};
