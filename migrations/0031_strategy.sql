-- Immutable snapshots. Singletons use the project UUID within their kind.
CREATE TABLE strategy_versions (
 project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('profile','growth','experiment','learning','limits')),
 id uuid NOT NULL,
 version integer NOT NULL CHECK(version > 0),
 data jsonb NOT NULL CHECK(jsonb_typeof(data)='object'),
 actor text NOT NULL,
 key_id uuid,
 created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(project_id,kind,id,version)
);
