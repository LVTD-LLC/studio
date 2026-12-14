-- Keep the unused phase column for rollback. Existing checklist rows retain their storage kind.
ALTER TABLE entries DROP CONSTRAINT entries_kind_check,
    ADD CONSTRAINT entries_kind_check CHECK(kind IN ('process','task','log','cron')),
    ADD COLUMN actor text;
CREATE TABLE agents (
    key_id uuid PRIMARY KEY REFERENCES api_keys ON DELETE CASCADE,
    name text NOT NULL, role text NOT NULL, description text NOT NULL, image text NOT NULL
);
-- Keep immutable attribution after key revocation, never store the token or request.
CREATE TABLE studio_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    key_id uuid, actor text NOT NULL, action text NOT NULL, entry_id uuid,
    created timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX studio_history_recent ON studio_history(owner_id, project_id, id DESC);
-- Operators approve destinations and roles; API clients never control network options.
CREATE TABLE reporting_targets (
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    alias text NOT NULL, host text NOT NULL, port integer NOT NULL CHECK(port BETWEEN 1 AND 65535),
    db_name text NOT NULL, login text NOT NULL, private_transport boolean NOT NULL DEFAULT false,
    PRIMARY KEY(project_id,alias)
);
ALTER TABLE connections ADD COLUMN statement text;
