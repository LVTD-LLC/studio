CREATE TABLE checklist_templates (
    owner_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    body text NOT NULL
);
ALTER TABLE entries
    ADD COLUMN assigned_owner boolean NOT NULL DEFAULT false,
    ADD COLUMN assigned_agent uuid REFERENCES agents(key_id) ON DELETE SET NULL,
    ADD CHECK (NOT (assigned_owner AND assigned_agent IS NOT NULL)),
    ADD CHECK (kind='task' OR (NOT assigned_owner AND assigned_agent IS NULL));
CREATE INDEX entries_assigned_agent ON entries(assigned_agent) WHERE assigned_agent IS NOT NULL;
