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
