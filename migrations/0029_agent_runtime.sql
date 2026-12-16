ALTER TABLE agents
    ADD COLUMN openclaw_release text,
    ADD COLUMN default_model text,
    ADD COLUMN reported_at timestamptz;
