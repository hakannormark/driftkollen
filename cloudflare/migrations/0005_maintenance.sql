CREATE TABLE maintenance_tasks (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL,
 cycle TEXT NOT NULL,
 month TEXT,
 status TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 retry_after TEXT,
 detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX maintenance_pending ON maintenance_tasks(status,cycle);
CREATE TABLE collector_lease (
 id INTEGER PRIMARY KEY CHECK(id=1),
 owner TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
