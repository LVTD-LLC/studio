-- Execution responsibility is independent of the person editing the inventory.
ALTER TABLE entries ADD COLUMN runner text
    CHECK (runner IS NULL OR (kind = 'cron' AND octet_length(runner) BETWEEN 1 AND 100));
