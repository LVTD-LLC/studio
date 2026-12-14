-- A GitHub disconnect removes the cached history, not the underlying repository.
CREATE TABLE github_changes (
    project_id uuid NOT NULL,
    provider text NOT NULL DEFAULT 'github' CHECK(provider='github'),
    kind text NOT NULL CHECK(kind IN ('pull','commit')),
    ref text NOT NULL,
    title text NOT NULL,
    author text NOT NULL,
    shipped timestamptz NOT NULL,
    PRIMARY KEY (project_id,kind,ref),
    FOREIGN KEY(project_id,provider) REFERENCES connections ON DELETE CASCADE
);
CREATE INDEX github_recent ON github_changes(project_id,kind,shipped DESC,ref);
