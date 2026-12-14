-- Existing and new sources get a first refresh on the next worker tick.
ALTER TABLE connections ADD COLUMN refresh_due timestamptz NOT NULL DEFAULT now();
CREATE INDEX connections_due ON connections(refresh_due);
