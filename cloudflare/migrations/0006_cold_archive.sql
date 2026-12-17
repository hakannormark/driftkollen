-- Original objects retain their identities. Only the location of their bytes changes.
CREATE TABLE object_archives (
 key TEXT PRIMARY KEY REFERENCES objects(key),
 url TEXT NOT NULL,
 verified_at TEXT NOT NULL,
 evicted_at TEXT
);
CREATE TABLE delete_quotas (day TEXT PRIMARY KEY, deletes INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER object_evicted AFTER UPDATE OF evicted_at ON object_archives
WHEN OLD.evicted_at IS NULL AND NEW.evicted_at IS NOT NULL BEGIN
 UPDATE storage_usage SET bytes=bytes-(SELECT bytes FROM objects WHERE key=NEW.key),object_count=object_count-1 WHERE id=1;
END;
DROP TRIGGER objects_removed;
CREATE TRIGGER objects_removed AFTER DELETE ON objects
WHEN NOT EXISTS (SELECT 1 FROM object_archives WHERE key=OLD.key AND evicted_at IS NOT NULL) BEGIN
 UPDATE storage_usage SET bytes=bytes-OLD.bytes,object_count=object_count-1 WHERE id=1;
END;
