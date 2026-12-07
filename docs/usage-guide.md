# Algolia Search usage guide

Tasks in the order you do them. For orientation, see the [README](README.md); for every field and error, see the [API reference](api-reference.md). Placeholders are listed in the README.

For: integrators and operators.

## Contents

1. [Install the extension and check its table](#1-install-the-extension-and-check-its-table)
2. [Send a batch of records](#2-send-a-batch-of-records)
3. [Read the sync watermark](#3-read-the-sync-watermark)
4. [Search an index](#4-search-an-index)
5. [Delete an object](#5-delete-an-object)
6. [List the indexes of an application](#6-list-the-indexes-of-an-application)
7. [Check settings and audit events](#7-check-settings-and-audit-events)
8. [Stop it and remove its data](#8-stop-it-and-remove-its-data)
9. [Follow the data end to end](#9-follow-the-data-end-to-end)

## 1. Install the extension and check its table

**Goal**: Have the extension installed in a project, with its table in place.

**Before you start**: You are an operator of the project. No snippet belongs to this task.

1. Install the extension in the project and consent to the permissions listed in the [README](README.md#4-install-and-configure). The install runs the migration `001_init`. Bind the role `algolia-search-api` to your Algolia application: the application id as user name and the API key as password, for the host `<algolia-app-id>.algolia.net`.
2. Note the Algolia application id you will send in `app_id`. It is a non-secret id of 1 to 32 letters or digits.
3. Get a token the gateway accepts for the extension's routes. The tasks below read it from `K9O_OPERATOR_TOKEN`.

**Check**: The project has the table `algolia_sync_state` in the schema `k9o_<proj_id>_ext_algolia_search`, with no rows.

**When it goes wrong**:

- You called `/hooks/enable` or `/hooks/configure` and got `503 ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE`: both routes always refuse. Bind the role instead; the install needs no call to them.
- The table is missing: the migration `001_init` did not run. Check the install's state in the Console.

**Next**: send a batch (task 2).

## 2. Send a batch of records

**Goal**: Send records to one index and see what the extension answers.

**Before you start**: Task 1 is done. You have `<algolia-app-id>`, an `<index-name>` and records to send. Each record is at most 10240 bytes as JSON, and a call carries at most 1000 records.

1. Fill the placeholders and run the snippet. It sends one record as an `addObject` action to `/index/batch`.

`snippets/illustrative/batch-index.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Send records to one index. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search/index/batch" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "app_id": "<algolia-app-id>",
  "index_name": "<index-name>",
  "records": [
    {
      "objectID": "<object-id>",
      "title": "<record-title>"
    }
  ]
}'

# Status 200: body is { ok: true, synced: <number of records sent> }
# Code ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. Check that algolia-search-api is bound for the application in app_id.
# Code ALGOLIA_RECORD_TOO_LARGE: A record is larger than 10240 bytes as JSON. Nothing was sent.
```

2. Read the answer. The extension validates `app_id`, the index name, the record count and each record's size, in that order, sends the records and writes the watermark row.

**Check**: The status is 200 with `{ "ok": true, "synced": 1 }`, and `algolia_sync_state` has a row for the index with `record_count` 1. A call with `records` empty or missing returns `synced` 0 and writes the row with `record_count` 0; no record reaches Algolia.

**When it goes wrong**:

- `413 ALGOLIA_RECORD_TOO_LARGE`: one record is over 10240 bytes as JSON. Shrink it.
- `400 ALGOLIA_INVALID_APP_ID`: `app_id` is missing or is not 1 to 32 letters or digits.
- An error with no `ALGOLIA_` code: the index name is invalid, or the batch holds more than 1000 records.

**Next**: read the watermark (task 3).

## 3. Read the sync watermark

**Goal**: Read the per-index rows of `algolia_sync_state`.

**Before you start**: You have a plugin token for the project with the extension's own tables granted.

1. Fill the placeholders and run the snippet. It prints each row's index name, last sync time and record count.

`snippets/illustrative/read-sync-state.ts`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
// Read the sync rows with the extension client. Run it inside a function or script that holds a plugin token
// for the project, with the extension's own tables granted to it.

import { createExtensionClient } from "@k9o/extension-runtime";

const k9o = createExtensionClient({
  context: {
    pluginToken: process.env["K9O_PLUGIN_TOKEN"] ?? "",
    baseUrl: "<gateway-url>",
    projectId: "<project-id>",
    projectSlug: "<project-slug>",
  },
});

const { rows } = await k9o.tables.query("algolia_sync_state", {}, { limit: 50 });
for (const row of rows) {
  console.log(row["id"], row["last_sync_at"], row["record_count"]);
}
```

**Check**: Each row's `id` is an index name, and `record_count` is the number of records in the last batch call for it. A `record_count` of `0` means that call carried no record.

**When it goes wrong**:

- No rows: no batch call has finished successfully.
- A table access error: the token does not hold read access to the extension's tables.

**Next**: search an index (task 4).

## 4. Search an index

**Goal**: Send a query for an index and handle the answer.

**Before you start**: As for task 2.

1. Send the query. `query` is trimmed and cut at 512 characters; `hits_per_page` defaults to 20 and is capped at 1000; `page` defaults to 0.

`snippets/illustrative/search-index.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Search one index. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search/index/search" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "app_id": "<algolia-app-id>",
  "index_name": "<index-name>",
  "query": "<search-text>",
  "hits_per_page": 20,
  "page": 0
}'

# Status 200: body is the Algolia query response, unchanged.
# Code ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. Check that algolia-search-api is bound for the application in app_id.
```

**Check**: A valid request returns `200` with the Algolia query response.

**When it goes wrong**:

- `400 ALGOLIA_INVALID_APP_ID`: send a valid `app_id`.
- An error with no `ALGOLIA_` code and the message `algolia-search: invalid index name`: fix `index_name`.
- A field such as `sync_batch_size` in the body changes nothing.

**Next**: delete an object (task 5).

## 5. Delete an object

**Goal**: Remove one object from an index.

**Before you start**: As for task 2.

1. Send the object id.

`snippets/illustrative/delete-object.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Delete one object from an index. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search/index/delete" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "app_id": "<algolia-app-id>",
  "index_name": "<index-name>",
  "object_id": "<object-id>"
}'

# Status 200: body is the Algolia delete response, unchanged.
# Code ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. Check that algolia-search-api is bound for the application in app_id.
# Status 400 and code ALGOLIA_BATCH_FAILED: object_id was missing or blank on this route.
```

**Check**: A valid request returns `200` with the Algolia delete response. A collection delete does not remove anything from an index: the extension has no hook.

**When it goes wrong**:

- `400 ALGOLIA_BATCH_FAILED` with the message `object_id is required.`: send a non-blank `object_id`. On this route the code means a missing id, not a failed batch.

**Next**: list the indexes (task 6).

## 6. List the indexes of an application

**Goal**: Ask for the indexes of one Algolia application.

**Before you start**: As for task 2.

1. Send the application id.

`snippets/illustrative/list-indices.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# List the indexes of one Algolia application. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/algolia-search/api/algolia-search/index/list" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "app_id": "<algolia-app-id>"
}'

# Status 200: body is the Algolia index listing, unchanged.
# Code ALGOLIA_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. Check that algolia-search-api is bound for the application in app_id.
```

**Check**: A valid `app_id` returns `200` with the Algolia index listing. A missing or malformed one returns `400 ALGOLIA_INVALID_APP_ID`.

**When it goes wrong**: `app_id` is lower-cased and must be 1 to 32 letters or digits.

**Next**: check settings and events (task 7).

## 7. Check settings and audit events

**Goal**: Know which settings apply and which audit events the extension writes.

**Before you start**: The extension is installed.

1. The settings are fixed: `audit_api_calls_enabled` is `false`, `auto_sync_on_write` is `true` and reads nothing, and `sync_batch_size` is `1000`. No install setting and no request value changes them.
2. The event `extension.algolia-search.index.batch_synced` is not written: `audit_api_calls_enabled` is `false`.
3. The event `extension.algolia-search.install.removed` is written by `/hooks/purge` only (task 8).

**Check**: The audit record shows no `batch_synced` event after a batch call.

**When it goes wrong**: You expect an event after a call, or a collection write to start a sync: the extension writes none and starts none. Send records to `/index/batch` yourself.

**Next**: stop it (task 8).

## 8. Stop it and remove its data

**Goal**: Stop using the extension and remove its stored data.

**Before you start**: You know whether you need the rows: removal drops them. The extension holds no credential; the key stays in the binding of `algolia-search-api`.

1. Stop calling the routes.
2. Call `/hooks/purge`. It writes `extension.algolia-search.install.removed` and returns `{ "ok": true }`. It deletes no row.
3. Uninstall the extension. The down migration drops `algolia_sync_state`.

**Check**: The audit record shows the removal event, and the table is absent after uninstall.

**When it goes wrong**: Rows remain after `/hooks/purge`: the route does not delete rows; the down migration does. Index content in Algolia is outside the extension and stays until you delete it there.

**Next**: none.

## 9. Follow the data end to end

**Goal**: Know what arrives, where it is stored and what leaves.

**Arrives**:

- A request on one of the four index routes with `app_id`, `index_name` and the route's own fields.
- A request on `/hooks/purge`.

**Stored**:

- `algolia_sync_state`: the index name, the time of the call and the record count, written by a batch call that succeeds. Record content, queries and filters are not stored.

**Leaves**:

- The records, search text, filters and object ids you send, to `https://<algolia-app-id>.algolia.net` through the platform's authenticated send under the role `algolia-search-api`. The platform adds the application id and the API key.
- One audit event, `extension.algolia-search.install.removed`, on `/hooks/purge`.

**Check**: After a successful batch call, the only change in the project is the row for the index in `algolia_sync_state`.
