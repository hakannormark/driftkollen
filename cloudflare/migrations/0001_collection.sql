CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO state(key,value) VALUES ('active','');
CREATE TABLE releases (
 id TEXT PRIMARY KEY, snapshot_key TEXT NOT NULL, created_at TEXT NOT NULL,
 previous_id TEXT NOT NULL, manifest_json TEXT NOT NULL
);
CREATE TABLE runs (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, started_at TEXT NOT NULL,
 finished_at TEXT, status TEXT NOT NULL, summary_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX runs_started ON runs(started_at DESC);
CREATE TABLE source_status (
 source TEXT PRIMARY KEY, checked_at TEXT NOT NULL, successful_at TEXT,
 coverage_end TEXT, status TEXT NOT NULL, error TEXT, run_id TEXT NOT NULL
);
CREATE TABLE chains (
 id TEXT PRIMARY KEY, publisher TEXT NOT NULL, version INTEGER NOT NULL,
 published_at INTEGER NOT NULL, complete INTEGER NOT NULL, content_hash TEXT NOT NULL
);
CREATE INDEX chains_publication ON chains(published_at DESC);
CREATE TABLE chain_revisions (
 id TEXT NOT NULL, version INTEGER NOT NULL, content_hash TEXT NOT NULL,
 raw_key TEXT NOT NULL, retrieved_at TEXT NOT NULL,
 PRIMARY KEY(id,version,content_hash)
);
CREATE TABLE objects (
 key TEXT PRIMARY KEY, bytes INTEGER NOT NULL, created_at TEXT NOT NULL
);
