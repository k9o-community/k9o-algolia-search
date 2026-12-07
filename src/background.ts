/**
 * The packaged sandbox function for algolia-search: one invoke server hosting the BFF routes (`k9o.bff.dispatch`).
 * `bun run build:function` bundles it to dist/function/background.js. The callback client is built per frame from the dispatch
 * context; the registry client is built from an inert boot context and does no I/O.
 *
 * The plugin token rides each frame, so each request builds its own route sender. The application id and the API key are bound to
 * the `algolia-search-api` role by the platform; this code never holds either, and the host is the application's own `{app}.algolia.net`, built from the non-secret `app_id` request field (validated, used for the host only).
 */
import { createExtensionClient, startInvokeServer } from "@k9o/extension-runtime";
import { registerRoutes } from "./main.ts";
import { createRouteSender } from "./route-sender.ts";
import { algoliaOrigin } from "./validate.ts";

const EXTENSION_SLUG = "algolia-search";

const registry = createExtensionClient({
  context: { pluginToken: "boot-inert", baseUrl: "http://127.0.0.1:0", projectId: "boot", projectSlug: "boot" },
});

registerRoutes(
  registry.bff,
  (ctx) => createExtensionClient({ context: ctx.client }),
  (ctx, appId) => {
    const { baseUrl, projectSlug, pluginToken } = ctx.client;
    if (baseUrl === undefined || projectSlug === undefined || pluginToken === undefined) {
      throw new Error("dispatch context incomplete: the frame carries no baseUrl, projectSlug or pluginToken");
    }
    return createRouteSender({ baseUrl, projectSlug, extensionSlug: ctx.client.extensionSlug ?? EXTENSION_SLUG, pluginToken }, algoliaOrigin(appId));
  },
);

startInvokeServer(registry.functions, { bff: registry.bff, hooks: registry.hooks, webhookIngress: registry.webhookIngress });
