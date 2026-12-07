/**
 * Effective install settings for algolia-search.
 *
 * The platform offers no install-settings reader to an extension yet (the SDK
 * has none), so the SPEC DEFAULT applies and no request value is read. A
 * caller never decides the install's configuration: a body value changes
 * nothing.
 *
 * Defaults: the documented feature-flag defaults.
 */

export interface AlgoliaSettings {
  /** Spec: `audit_api_calls_enabled`, default false. */
  readonly audit_api_calls_enabled: boolean;
  /** Spec: `sync_batch_size`, default 1000 (max records per batch call). */
  readonly sync_batch_size: number;
}

export const SPEC_DEFAULT_SETTINGS: AlgoliaSettings = Object.freeze({
  audit_api_calls_enabled: false,
  sync_batch_size: 1000,
});

/** The effective settings today: the spec defaults. */
export function effectiveSettings(): AlgoliaSettings {
  return SPEC_DEFAULT_SETTINGS;
}
