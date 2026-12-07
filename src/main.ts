/**
 * k9o-algolia-search: main entry point.
 *
 * Install is not handled here. No extension holds a
 * vendor credential, at install, at rest or at use. The Algolia API key is
 * bound by the platform and attached to outbound calls inside the platform
 * boundary; that authenticated-send verb is not extension-callable yet. Until
 * it is, enable/configure refuse rather than store a secret, and the outbound
 * operations (outbound.ts) refuse for the same reason.
 *
 * The former search-key endpoint handed a stored, long-lived search-only API
 * key to every authenticated frontend consumer. A vendor credential held at
 * rest and issued onward is exactly what the ruling forbids, so it refuses.
 *
 * BFF routes:
 *   POST /index/batch | /index/search | /index/delete | /index/list
 *        (`app_id`, the non-secret application id, names the host `{app}.algolia.net` and nothing else; the platform's credential
 *        route places the application id and the API key from the credential, and no request field carries the key)
 *   POST /hooks/enable | /hooks/configure   -> refuse
 *   GET  /index/search-key                  -> refuse
 *   POST /hooks/purge                       -> harmless (nothing is held)
 */

import type { BffNamespace, DispatchContext, ExtensionClient } from "@k9o/extension-runtime";
import { AlgoliaExtensionError, ALGOLIA_ERROR_CODE } from "./errors.ts";
import type { AuthenticatedSender } from "./outbound.ts";
import { validateAppId } from "./validate.ts";
import {
  handleBatch,
  handleSearch,
  handleDelete,
  handleList,
  type HandlerDeps,
} from "./handlers.ts";

/** Why every credential-handling entry point refuses. */
export const RETIRED_MESSAGE =
  "Algolia Search install is retired until the platform's credential service is available. An extension may not hold a vendor API key, so keys are bound and attached by the platform, which does not offer authenticated send to extensions yet (ruling 2026-10-10).";

export {
  batchIndex,
  searchIndex,
  deleteObject,
  listIndices,
  refusingSender,
  ALGOLIA_SEARCH_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "./outbound.ts";

function retired(): AlgoliaExtensionError {
  return new AlgoliaExtensionError(ALGOLIA_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired: refuses. See RETIRED_MESSAGE. */
export async function install(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Retired: refuses. See RETIRED_MESSAGE. */
export async function configure(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Retired: refuses. No search-only key is held or issued to browsers. */
export async function getSearchKey(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Retired: nothing is held, so there is nothing to clear. */
export function uninstall(): void {}

type Req = { body?: unknown };
const bodyOf = (req: Req) => (req.body ?? null) as Record<string, unknown> | null;

/** The routes this package serves. */
export const ROUTE_PATHS = ["/hooks/enable", "/hooks/configure", "/hooks/purge", "/index/batch", "/index/search", "/index/delete", "/index/list", "/index/search-key"] as const;

/**
 * Register the BFF routes on a `bff` namespace. Importing this module creates no client and registers nothing; the callback
 * client is built from each request's dispatch context, because the plugin token rides each frame and a load-time client goes
 * stale in a warm sandbox.
 */
export function registerRoutes(
  bff: BffNamespace,
  clientFor: (ctx: DispatchContext) => Pick<ExtensionClient, "tables" | "audit">,
  senderFor?: (ctx: DispatchContext, appId: string) => AuthenticatedSender,
): void {
  const depsFor = (ctx: DispatchContext, body: Record<string, unknown> | null): HandlerDeps => {
    const k9o = clientFor(ctx);
    const deps: HandlerDeps = { tables: k9o.tables as unknown as HandlerDeps["tables"], audit: k9o.audit as unknown as HandlerDeps["audit"] };
    if (senderFor !== undefined) deps.sender = senderFor(ctx, validateAppId(body?.["app_id"]));
    return deps;
  };

  bff.handle("/hooks/enable", async () => install());
  bff.handle("/hooks/configure", async () => configure());

  bff.handle("/hooks/purge", async (_req, ctx) => {
    await clientFor(ctx).audit.emit("extension.algolia-search.install.removed", {});
    return { status: 200, body: { ok: true } };
  });

  bff.handle("/index/batch", async (req, ctx) => handleBatch(bodyOf(req), depsFor(ctx, bodyOf(req))));
  bff.handle("/index/search", async (req, ctx) => handleSearch(bodyOf(req), depsFor(ctx, bodyOf(req))));
  bff.handle("/index/delete", async (req, ctx) => handleDelete(bodyOf(req), depsFor(ctx, bodyOf(req))));
  bff.handle("/index/list", async (req, ctx) => handleList(bodyOf(req), depsFor(ctx, bodyOf(req))));
  bff.handle("/index/search-key", async () => getSearchKey());
}
