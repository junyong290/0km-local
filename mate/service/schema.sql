CREATE TABLE IF NOT EXISTS invites(uid TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(
  uid TEXT NOT NULL REFERENCES invites(uid), job TEXT NOT NULL, digest TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('running','unknown','done')), charge INTEGER NOT NULL CHECK(charge>=0),
  created INTEGER NOT NULL, elapsed INTEGER, prompt INTEGER, completion INTEGER, result TEXT,
  PRIMARY KEY(uid,job)
);
CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created);
CREATE INDEX IF NOT EXISTS jobs_live ON jobs(state,created);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY CHECK(id=1), reserved INTEGER NOT NULL CHECK(reserved>=0));
INSERT OR IGNORE INTO ledger SELECT 1, COALESCE(SUM(charge),0) FROM jobs;
CREATE TRIGGER IF NOT EXISTS add_cost AFTER INSERT ON jobs BEGIN
  UPDATE ledger SET reserved=reserved+NEW.charge WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS reconcile AFTER UPDATE OF charge ON jobs BEGIN
  UPDATE ledger SET reserved=reserved+NEW.charge-OLD.charge WHERE id=1;
END;
CREATE TABLE IF NOT EXISTS pauses(day INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS test_models(uid TEXT PRIMARY KEY REFERENCES invites(uid), model TEXT NOT NULL);

-- Keep existing credentials and usage intact. Legacy invites have no policy row.
CREATE TABLE IF NOT EXISTS invite_rules(
  uid TEXT PRIMARY KEY REFERENCES invites(uid),
  batch TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal>0),
  starts INTEGER NOT NULL, max_uses INTEGER NOT NULL CHECK(max_uses BETWEEN 1 AND 3),
  revoked INTEGER, UNIQUE(batch,ordinal)
);
