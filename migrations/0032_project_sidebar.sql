-- NULL follows the default navigation; an empty list keeps only the pinned links.
ALTER TABLE projects ADD COLUMN sidebar text[];
