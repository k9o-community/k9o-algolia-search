# Algolia Search

Algolia Search exposes four index routes (batch, search, delete, list) that build Algolia REST requests and hand them to the platform's authenticated sender, and keeps one table, `algolia_sync_state`, for a per-index sync watermark. It connects to Algolia in one direction: the extension builds the request, and the platform attaches the Algolia API key and sends it.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

Before you start, you need the extension installed, an Algolia credential bound to the role `algolia-search-api`, your application id and a token the gateway accepts for its routes. There is no SDK method for these routes; call them over HTTP.

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search/index/search" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "app_id": "<algolia-app-id>",
  "index_name": "<index-name>",
  "query": "<search-text>"
}'
```

The longer example is [search-index.sh](snippets/illustrative/search-index.sh).

## 2. What it does and does not do

Algolia Search:

- Serves `/index/batch`, `/index/search`, `/index/delete` and `/index/list`. Each builds an Algolia request and hands it to the platform's authenticated send under the role `algolia-search-api`, on the host `<algolia-app-id>.algolia.net`.
- Validates input before any request is sent: application id (1 to 32 letters or digits, lower-cased, checked first), index name (1 to 100 characters of letters, digits, `_` and `-`), record size (10240 bytes as JSON), batch size (1000 records), search text (cut at 512 characters) and filters (cut at 2048 characters).
- Writes one row per index to `algolia_sync_state` (key `id` = the index name) when a batch call finishes: the time of the call and the number of records in it.
- Serves `/hooks/purge`, which writes one audit event and returns `{ "ok": true }`.
- Uses the non-secret `app_id` of each index request only to build the destination host. It is stored nowhere, and no header or body the extension builds carries it. The platform places the application id and the API key from the bound credential.

Algolia Search does not:

- Hold an Algolia API key, at install, at rest or at use.
- Complete a call when the platform's authenticated send does not complete. The call returns `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`.
- Install or configure anything. `/hooks/enable` and `/hooks/configure` always return `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`. There is no install wizard, no index name setting, no searchable-attribute, faceting, ranking or typo-tolerance setting, and nothing pushes index settings to Algolia.
- Hand a search-only key to a browser. `/index/search-key` always returns `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`.
- Sync a collection. It declares no hook, no workflow step and no schedule, and no code reads a collection, so a write to a collection triggers nothing. Records reach Algolia only through the `records` field of a `/index/batch` request.
- Read the feature flag `auto_sync_on_write`. The manifest declares it with default `true`; no code reads it and it changes nothing.
- Update or partially update a record. A batch sends one `addObject` action per record.
- Page through a large collection, retry, queue or schedule a batch. A batch is one request body of at most 1000 records, handled in one call.
- Use Gate identity context for personalisation. A search sends only the fields in section 2.
- Write the audit event `extension.algolia-search.index.batch_synced`. The flag that enables it is `false` and nothing changes it.
- Show a Console page. It declares no Console surface.
- Read settings from the install or from a request. The defaults in section 4 always apply.

### Routes

The routes are served at `<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search<path>`. The function that serves them is `bff`. Each route takes `Authorization: Bearer <operator-token>` and a JSON body. The extension registers each handler on its path and checks no HTTP method; the guide sends `POST`.

| Route | What it does | Result |
|---|---|---|
| `/index/batch` | Sends up to 1000 records to an index | 200, or an error in section 5 |
| `/index/search` | Queries an index | 200, or an error in section 5 |
| `/index/delete` | Deletes one object from an index | 200, or an error in section 5 |
| `/index/list` | Lists the indexes of an application | 200, or an error in section 5 |
| `/index/search-key` | Always refuses | 503 |
| `/hooks/enable` | Always refuses | 503 |
| `/hooks/configure` | Always refuses | 503 |
| `/hooks/purge` | Writes the removal audit event | 200 |

The request, response and errors of each route are in the [API reference](api-reference.md).

## 3. Requirements

| Need | Detail |
|---|---|
| Project | A project with the extension installed and consent given for the permissions in section 4. |
| Token | A token the gateway accepts for the extension's runtime API in the project. The code names no role; the gateway applies its own rule for the runtime API. |
| Algolia application id | A non-secret id of 1 to 32 letters or digits, sent in `app_id` with every index request. |
| Runtime | One sandbox function, `bff`, on the `bun` runtime, with runtime tier `wasm`. Extension version `1.2.0`. |
| Credential | The role `algolia-search-api` (issuer `algolia`, shape `http_basic`: the application id as user name, the API key as password), bound to the host `{app}.algolia.net`. |

## 4. Install and configure

Permissions the install asks you to consent to, as the manifest declares them:

| Permission | Why |
|---|---|
| Authenticated send for the role `algolia-search-api` (`egress.authenticated_send`) | Every Algolia request is sent through the platform under this role. |
| Read and write its own tables (`tables.read`, `tables.write` on `_self`) | The extension writes `algolia_sync_state`. |

The extension has no hooks, no webhook ingress and no schedule.

Settings. The manifest declares two feature flags, scope `project`. The extension's code also holds one fixed value, `sync_batch_size`. The platform offers an extension no install-settings reader, so the default in the table is the value in force. Setting a flag on the install, or sending a value in a request body, changes nothing.

| Name | Type | Default | Effect of the default |
|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | No `extension.algolia-search.index.batch_synced` event is written. |
| `auto_sync_on_write` | boolean | `true` | None. No code reads it. |
| `sync_batch_size` | integer | `1000` | A batch of more than 1000 records is refused. The manifest does not declare it. |

## 5. Troubleshooting

| You see | Cause | Fix |
|---|---|---|
| `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` from `/index/batch`, `/index/search`, `/index/delete` or `/index/list` | The platform's authenticated send did not complete. No Algolia response was received. | Check that the role `algolia-search-api` is bound for the application in `app_id`, then retry. |
| `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE` from `/hooks/enable`, `/hooks/configure` or `/index/search-key` | The routes always refuse. | Do not call them. The extension has no install step and issues no search key. |
| `400 ALGOLIA_INVALID_APP_ID` | `app_id` is missing or is not 1 to 32 letters or digits. Checked before the other input of the route. | Send the application id in `app_id`. |
| `413 ALGOLIA_RECORD_TOO_LARGE` | One record is larger than 10240 bytes as JSON. | Send a smaller record. The batch sends nothing. |
| An error with no `ALGOLIA_` code and the message `algolia-search: invalid index name` | `index_name` is empty or has a character outside `a-z A-Z 0-9 _ -`, or is longer than 100 characters. | Fix the index name. |
| An error with no `ALGOLIA_` code and a message that begins `algolia-search: batch has` | More than 1000 records in one request. | Send at most 1000 records per request. |
| `400 ALGOLIA_BATCH_FAILED` and the message `object_id is required.` | `/index/delete` got no `object_id`, or a blank one. | Send `object_id`. |
| `/index/batch` returns 200 and `synced` is `0` | `records` is missing, is not an array, or is empty. The extension makes no Algolia call and writes the watermark row with `record_count` 0. | Send at least one record. |
| A row in `algolia_sync_state` and no record in Algolia | A batch with an empty `records` writes the row without a call to Algolia. | Read `record_count`: 0 means no record was sent. |
| No `batch_synced` audit event | `audit_api_calls_enabled` is `false` and nothing changes it. | None. |
| A write to a collection does not reach Algolia | The extension has no hook or workflow step. `auto_sync_on_write` changes nothing. | Send the records to `/index/batch` yourself. |
| A request value `sync_batch_size` or `audit_api_calls_enabled` has no effect | The extension never reads settings from a request. | None. |
| `401 ALGOLIA_ADMIN_KEY_INVALID` | Algolia answered 401. | Replace the bound key. |
| `404 ALGOLIA_INDEX_NOT_FOUND` | Algolia answered 404. | Check the index name. |
| `429 ALGOLIA_API_RATE_LIMITED` | Algolia answered 429. | Retry after a pause. |
| `422 ALGOLIA_BATCH_FAILED` | Algolia answered another non-success status. | Read the status in the message. |
| `502 ALGOLIA_UPSTREAM_ERROR` | Algolia answered with a body that is not JSON. | Retry. |

## 6. What it stores and where it sends data

**Table.** The migration `001_init` creates `algolia_sync_state` in the schema `k9o_<proj_id>_ext_algolia_search`. A row has `id` (the index name), `last_sync_at`, `record_count`, `installed_at` and `index_count`. The extension writes `id`, `last_sync_at` and `record_count`. It never writes `installed_at` or `index_count`, so they hold their defaults. The table holds no record content and no personal data. The extension sets no retention period and deletes no row. The down migration drops the table.

**Outbound.** Index requests go through the platform's authenticated send under the role `algolia-search-api`, to `https://<algolia-app-id>.algolia.net`:

| Operation | Request |
|---|---|
| Batch | `POST /1/indexes/<index-name>/batch`, body `{ "requests": [ { "action": "addObject", "body": <record> }, ... ] }` |
| Search | `POST /1/indexes/<index-name>/query`, body `{ "query", "hitsPerPage", "page", "filters" }` |
| Delete | `DELETE /1/indexes/<index-name>/<object-id>` |
| List | `GET /1/indexes` |

Each carries the header `Content-Type: application/json`. The platform adds the application id and the API key. The records, search text and filters you send reach Algolia.

**Secrets.** No secret is read, stored or logged by the extension.

**Audit.** The one event the extension writes is listed in the [API reference](api-reference.md#6-events-the-extension-writes). A `/hooks/purge` call does not delete any table row.

## 7. Limits

| Limit | Value |
|---|---|
| Records per batch call | 1000 |
| Size of one record | 10240 bytes, measured as JSON |
| Index name | 1 to 100 characters, `a-z A-Z 0-9 _ -` |
| Algolia application id | 1 to 32 letters or digits |
| Search text | cut at 512 characters |
| Filters | cut at 2048 characters |
| Hits per page | 20 when omitted; at most 1000 |
| Page | 0 when omitted; a negative value becomes 0 |

The extension sets no rate limit, timeout or retry of its own. A read of its table returns what the platform's table API returns.

## 8. Placeholders

| Placeholder | Meaning |
|---|---|
| `<gateway-url>` | The base URL of the project's gateway. |
| `<project-slug>` | The project's slug. |
| `<project-id>` | The project's id. |
| `<operator-token>` | A token the gateway accepts for the extension's routes, read from the environment (`K9O_OPERATOR_TOKEN`). |
| `<algolia-app-id>` | Your Algolia application id: 1 to 32 letters or digits. |
| `<index-name>` | An index name: 1 to 100 characters from `a-z`, `A-Z`, `0-9`, `_` and `-`. |
| `<object-id>` | The Algolia `objectID` of a record. |
| `<record-title>` | A field value in a record you send. |
| `<search-text>` | The text a search looks for. |
| `<path>` | A route path from section 2. |
| `<record>` | One record object you send. |

## 9. Where to go next

- [Usage guide](usage-guide.md): install it, send a batch, search, delete, list, read the watermark, stop it and remove its data.
- [API reference](api-reference.md): every route, table, setting, event and error.
