-- Separate from editable project entries: these are observations, not schedules.
CREATE TABLE cron_inventory (
    key_id uuid PRIMARY KEY REFERENCES api_keys ON DELETE CASCADE,
    checked bigint NOT NULL,
    jobs jsonb NOT NULL
);
CREATE TABLE cron_choices (
    key_id uuid REFERENCES cron_inventory ON DELETE CASCADE,
    job_id uuid NOT NULL,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    PRIMARY KEY (key_id, job_id)
);
