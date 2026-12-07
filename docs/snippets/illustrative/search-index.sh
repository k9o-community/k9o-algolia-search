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
