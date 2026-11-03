CREATE TABLE storage_usage (id INTEGER PRIMARY KEY CHECK(id=1), bytes INTEGER NOT NULL, object_count INTEGER NOT NULL);
INSERT INTO storage_usage SELECT 1,COALESCE(SUM(bytes),0),COUNT(*) FROM objects;
CREATE TRIGGER objects_added AFTER INSERT ON objects BEGIN
 UPDATE storage_usage SET bytes=bytes+NEW.bytes,object_count=object_count+1 WHERE id=1;
END;
CREATE TRIGGER objects_removed AFTER DELETE ON objects BEGIN
 UPDATE storage_usage SET bytes=bytes-OLD.bytes,object_count=object_count-1 WHERE id=1;
END;
CREATE TABLE write_quotas (day TEXT PRIMARY KEY, writes INTEGER NOT NULL DEFAULT 0);
CREATE TABLE live_heads (part TEXT PRIMARY KEY, object_key TEXT NOT NULL, fetched_at REAL NOT NULL, run_id TEXT NOT NULL);
