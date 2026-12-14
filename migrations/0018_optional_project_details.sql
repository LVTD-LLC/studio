-- A project can predate its domain. NULL keeps the unique constraint for real domains.
ALTER TABLE projects
    ALTER COLUMN domain DROP NOT NULL,
    ALTER COLUMN phase DROP NOT NULL,
    ALTER COLUMN phase DROP DEFAULT;
