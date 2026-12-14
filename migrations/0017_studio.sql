CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 name text NOT NULL, domain text NOT NULL, phase text NOT NULL DEFAULT 'Validation',
 UNIQUE(owner_id,domain)
);
CREATE TABLE entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('process','task','log')),
 category text NOT NULL, body text NOT NULL, status text NOT NULL DEFAULT 'open',
 created timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX entries_by_project ON entries(project_id,kind,created DESC);
CREATE TABLE connections (
 project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
 provider text NOT NULL, external_id text NOT NULL, credential bytea NOT NULL,
 snapshot jsonb, synced timestamptz, revision uuid NOT NULL DEFAULT gen_random_uuid(),
 PRIMARY KEY(project_id,provider)
);
