# Algolia Search API reference

Every function, route, table, setting, event and error of Algolia Search, version `1.2.0`. For orientation, see the [README](README.md).

URL of every route: `<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search<path>`. Every route takes a JSON body and `Authorization: Bearer <operator-token>`. The extension registers each handler on its path and checks no HTTP method.

## Contents

1. [Functions](#1-functions)
2. [Routes and webhooks](#2-routes-and-webhooks)
3. [Tables](#3-tables)
4. [Schedules](#4-schedules)
5. [Settings](#5-settings)
6. [Events the extension writes](#6-events-the-extension-writes)
7. [Errors](#7-errors)

## 1. Functions

The extension runs one sandbox function, `bff` (runtime `bun`, tier `sandbox`, runtime tier `wasm`, entry point `src/background.ts`). It serves every route below under the declared prefix `/api/algolia-search`. It has no schedule, no event subscription and no webhook ingress.

The function sends each Algolia request through the platform's authenticated send under the role `algolia-search-api`, to `https://<algolia-app-id>.algolia.net`. The platform adds the application id and the API key. When the send does not complete, the route returns `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`.

## 2. Routes and webhooks

The extension declares no webhook.

Fields in the input tables are read from the JSON body. A field of another type than the one listed is treated as missing. A body that is not an object is treated as an empty object.

### `/index/batch`

Sends records to one index as `addObject` actions, then writes the sync watermark.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | no: each call overwrites the watermark row of the index |
| Limits | 1000 records per call; 10240 bytes per record as JSON |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `index_name` | string | yes | | Trimmed, then 1 to 100 characters from `a-z A-Z 0-9 _ -`. |
| `records` | array of object | no | `[]` | At most 1000 items. Each item is at most 10240 bytes as JSON. A missing or non-array value is treated as `[]`. |
| `app_id` | string | yes | | 1 to 32 letters or digits, lower-cased. It names the destination host. |

Checks run in this order: `app_id`, `index_name`, the number of records, the size of each record. A failed check stops the call before any later step. A call with no record sends nothing to Algolia and writes the watermark row.

The request built for the sender: `POST /1/indexes/<index-name>/batch`, header `Content-Type: application/json`, body `{ "requests": [ { "action": "addObject", "body": <record> } ] }`. The index name is URL-encoded in the path.

**Output**

| Field | Type | Notes |
|---|---|---|
| `ok` | boolean | `true`. |
| `synced` | integer | The number of records in the request. |

On success the route upserts one row in `algolia_sync_state` (see section 3).

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (message `algolia-search: invalid index name "<name>"`) | set by the gateway | `index_name` fails the pattern. | Fix the name. |
| none (message `algolia-search: batch has <n> records; max is 1000 per call.`) | set by the gateway | More than 1000 records. | Send at most 1000. |
| `ALGOLIA_RECORD_TOO_LARGE` | 413 | A record is over 10240 bytes as JSON. The message names the record's `objectID` and size. | Shrink the record. |
| `ALGOLIA_INVALID_APP_ID` | 400 | `app_id` is missing or malformed. | Send a valid `app_id`. |
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. No row was written. | Check the binding of `algolia-search-api`, then retry. |

**Example**: `snippets/illustrative/batch-index.sh`

### `/index/search`

Queries one index.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | yes: it writes nothing |
| Limits | query 512 characters; filters 2048 characters; hits per page at most 1000 |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `app_id` | string | yes | | 1 to 32 letters or digits, lower-cased. |
| `index_name` | string | yes | | As for `/index/batch`. |
| `query` | string | no | `""` | Trimmed, cut at 512 characters. |
| `filters` | string | no | omitted | Cut at 2048 characters. An empty string is omitted from the request. |
| `hits_per_page` | number | no | `20` | The smaller of the value and 1000. The extension sets no lower bound. |
| `page` | number | no | `0` | The larger of the value and 0. |

The request built for the sender: `POST /1/indexes/<index-name>/query`, body `{ "query", "hitsPerPage", "page" }` plus `"filters"` when present.

**Output**: the Algolia response body, parsed as JSON and returned unchanged with status 200.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (message `algolia-search: invalid index name "<name>"`) | set by the gateway | `index_name` fails the pattern. | Fix the name. |
| `ALGOLIA_INVALID_APP_ID` | 400 | `app_id` is missing or malformed. | Send a valid `app_id`. |
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. | Check the binding of `algolia-search-api`, then retry. |
| a code in section 7 | per code | Algolia answered an error, or a body that is not JSON. | See section 7. |

**Example**: `snippets/illustrative/search-index.sh`

### `/index/delete`

Deletes one object from an index.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | no request value makes it so; the extension keeps no key |
| Limits | none set by the extension |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `app_id` | string | yes | | 1 to 32 letters or digits, lower-cased. |
| `index_name` | string | yes | | As for `/index/batch`. |
| `object_id` | string | yes | | Trimmed. URL-encoded in the path. |

The request built for the sender: `DELETE /1/indexes/<index-name>/<object-id>`, with no body.

**Output**: the Algolia response body, parsed as JSON and returned unchanged with status 200.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (message `algolia-search: invalid index name "<name>"`) | set by the gateway | `index_name` fails the pattern. | Fix the name. |
| `ALGOLIA_BATCH_FAILED` | 400 | `object_id` is missing or blank. The route returns this body itself, with the message `object_id is required.`, after it checks `app_id` and `index_name`. | Send `object_id`. |
| `ALGOLIA_INVALID_APP_ID` | 400 | `app_id` is missing or malformed. | Send a valid `app_id`. |
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. | Check the binding of `algolia-search-api`, then retry. |
| a code in section 7 | per code | Algolia answered an error, or a body that is not JSON. | See section 7. |

**Example**: `snippets/illustrative/delete-object.sh`

### `/index/list`

Lists the indexes of one Algolia application.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | yes: it writes nothing |
| Limits | none set by the extension |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `app_id` | string | yes | | 1 to 32 letters or digits, lower-cased. |

The request built for the sender: `GET /1/indexes`.

**Output**: the Algolia response body, parsed as JSON and returned unchanged with status 200.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `ALGOLIA_INVALID_APP_ID` | 400 | `app_id` is missing or malformed. | Send a valid `app_id`. |
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. | Check the binding of `algolia-search-api`, then retry. |
| a code in section 7 | per code | Algolia answered an error, or a body that is not JSON. | See section 7. |

**Example**: `snippets/illustrative/list-indices.sh`

### `/index/search-key`

Refuses every request. The extension holds no search-only key and issues none.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL |
| Idempotent | yes |
| Limits | none |

**Input**: not read. The source documents this route as a `GET`; the handler is registered on the path alone.

**Output**: none. The route returns the error below for every request.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | Every request. | None; a retry returns the same error. |

### `/hooks/enable` and `/hooks/configure`

Each route ignores its input and always returns `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`. The message says that Algolia install and configuration need the platform's credential service, because an extension may not hold an Algolia API key. Whatever a request carries, including a key, is not read, stored or echoed.

### `/hooks/purge`

Writes the removal audit event.

| | |
|---|---|
| Called by | the platform on removal, or a caller the gateway admits |
| Needs | a token the gateway accepts for the project of the URL |
| Idempotent | no: each call writes one event |
| Limits | none |

**Input**: none read.

**Output**

| Field | Type | Notes |
|---|---|---|
| `ok` | boolean | `true`. |

The route writes `extension.algolia-search.install.removed` with an empty payload, regardless of any flag. It deletes no table row and holds no credential to remove.

**Errors**: none from the extension.

**Example**: `snippets/illustrative/purge-install.sh`

## 3. Tables

### `algolia_sync_state`

Created by migration `001_init` in the schema `k9o_<proj_id>_ext_algolia_search`. The extension's function reads and writes it; an operator with table access can read it. The down migration `001_init.down` drops it. The extension sets no retention and no read page size; the platform's table API sets the page size.

One row per index name. Only `/index/batch` writes it, after its sends succeed (section 2).

| Column | Type | Null | Default | Meaning |
|---|---|---|---|---|
| `id` | text | no | | Primary key. The index name. |
| `last_sync_at` | timestamptz | yes | | Written on every batch call: the time of the call, as ISO 8601. |
| `record_count` | bigint | no | `0` | Written on every batch call: the number of records in that call. It replaces the earlier value; it is not a running total. |
| `installed_at` | timestamptz | no | `now()` | Set by the database when the row is created. The extension never writes it. |
| `index_count` | integer | no | `0` | The extension never writes it. |

The table has no index other than its primary key. It has no error counter column.

## 4. Schedules

None.

## 5. Settings

The manifest declares two feature flags, scope `project`. The code holds a third value, `sync_batch_size`. The platform offers an extension no install-settings reader, so the extension applies the defaults below. A value in a request body changes nothing, and no install can change them.

| Name | Type | Default | Range | Takes effect | Who changes it |
|---|---|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | `true`, `false` | The default is in force; no value is read. | nobody |
| `auto_sync_on_write` | boolean | `true` | `true`, `false` | No code reads it. | nobody |
| `sync_batch_size` | integer | `1000` | | The default is in force; no value is read. It is the largest `records` array `/index/batch` accepts. The manifest does not declare it. | nobody |

## 6. Events the extension writes

| Event | When | Payload |
|---|---|---|
| `extension.algolia-search.index.batch_synced` | After a batch call, only when `audit_api_calls_enabled` is `true`. The flag is `false`, so the event is not written. | `{ "index_name": string, "record_count": integer }` |
| `extension.algolia-search.install.removed` | `/hooks/purge`, every call. | `{}` |

## 7. Errors

The extension raises the codes below with the status shown. The platform raises its own errors (for example `K9O_UNAUTHORIZED`, `K9O_FORBIDDEN`, `K9O_BFF_INTERNAL_ERROR`); the extension does not redeclare them. An error carries no `reason` field.

| Code | Status | Where | Retry can succeed |
|---|---|---|---|
| `ALGOLIA_INVALID_APP_ID` | 400 | `/index/batch`, `/index/search`, `/index/delete`, `/index/list`: `app_id` missing or malformed | after correction |
| `ALGOLIA_BATCH_FAILED` | 400 | `/index/delete`: `object_id` missing or blank | after correction |
| `ALGOLIA_RECORD_TOO_LARGE` | 413 | `/index/batch`: a record over 10240 bytes as JSON | after the record is smaller |
| `ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | `/index/batch` (with a record), `/index/search`, `/index/delete`, `/index/list` when the send does not complete; `/index/search-key`, `/hooks/enable`, `/hooks/configure` always | for the index routes, after the binding is corrected |

Two input checks raise an error with no `ALGOLIA_` code: an invalid index name and a batch of more than 1000 records. The extension sets no status for them; the gateway does.

The index routes map Algolia's answer to these codes: `ALGOLIA_ADMIN_KEY_INVALID` (401, Algolia answered 401), `ALGOLIA_INDEX_NOT_FOUND` (404, answered 404), `ALGOLIA_API_RATE_LIMITED` (429, answered 429), `ALGOLIA_RECORD_TOO_LARGE` (413, answered 413), `ALGOLIA_BATCH_FAILED` (422, any other non-2xx answer) and `ALGOLIA_UPSTREAM_ERROR` (502, a 2xx answer whose body is not JSON).

The error body shape on the wire is the gateway's; the snippets read `code` and `message` from it.
