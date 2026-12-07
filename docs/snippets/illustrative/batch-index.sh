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
