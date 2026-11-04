CREATE TABLE history_revisions (
 month TEXT NOT NULL, object_key TEXT NOT NULL, fetched_at TEXT NOT NULL,
 meta_json TEXT NOT NULL, PRIMARY KEY(month,object_key)
);
INSERT OR IGNORE INTO history_revisions SELECT month,object_key,fetched_at,meta_json FROM history_months;
CREATE INDEX history_revision_date ON history_revisions(month,fetched_at DESC);
