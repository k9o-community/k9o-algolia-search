-- algolia-search: initial schema
-- Schema name: k9o_<proj_id>_ext_algolia_search

CREATE TABLE IF NOT EXISTS algolia_sync_state (
  id              TEXT        NOT NULL PRIMARY KEY,
  last_sync_at    TIMESTAMPTZ,
  record_count    BIGINT      NOT NULL DEFAULT 0,
  installed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  index_count     INTEGER     NOT NULL DEFAULT 0
);
