"""Single-workspace transactional store. No CV files are persisted."""

import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def connect(*, write=False):
    path = Path(os.getenv("RECRUITAI_DB", "var/recruitai.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=15)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        # Deleted personal data is overwritten, not left in free pages.
        db.execute("PRAGMA secure_delete=ON")
        if write:
            db.execute("BEGIN IMMEDIATE")
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize():
    with connect() as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript("""
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS candidates (
          id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
          data TEXT NOT NULL, fingerprint TEXT, version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL, UNIQUE(job_id,fingerprint));
        CREATE TABLE IF NOT EXISTS runs (
          id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
          snapshot TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS audit (
          id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
          subject TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY, expires REAL NOT NULL);
        """)


def unpack(row):
    return {
        **json.loads(row["data"]),
        "id": row["id"],
        "version": row["version"],
        "created_at": row["created_at"],
    }


def runs(db, job_id):
    """Newest first: [(row, snapshot)]."""
    return [
        (row, json.loads(row["snapshot"]))
        for row in db.execute(
            "SELECT * FROM runs WHERE job_id=? ORDER BY created_at DESC", (job_id,)
        )
    ]


def latest_run(db, job_id):
    row = db.execute(
        "SELECT * FROM runs WHERE job_id=? ORDER BY created_at DESC LIMIT 1", (job_id,)
    ).fetchone()
    return (row, json.loads(row["snapshot"])) if row else (None, None)


def erase_candidate(db, candidate_id, job_id):
    """Remove a person from the workspace, including every stored analysis."""
    db.execute("DELETE FROM candidates WHERE id=?", (candidate_id,))
    for row, snapshot in runs(db, job_id):
        for key in ("candidates", "results"):
            snapshot[key] = [c for c in snapshot[key] if c["id"] != candidate_id]
        # Older databases may hold a summary written by a model about this person.
        snapshot.pop("ai_summary", None)
        if snapshot["results"]:
            # The remaining ranks were relative to a pool that no longer exists.
            snapshot["engine"] = snapshot["engine"].removesuffix("+erased") + "+erased"
            db.execute(
                "UPDATE runs SET snapshot=? WHERE id=?",
                (json.dumps(snapshot), row["id"]),
            )
        else:
            db.execute("DELETE FROM runs WHERE id=?", (row["id"],))


def erase_job(db, job_id):
    for table in ("runs", "candidates"):
        db.execute(f"DELETE FROM {table} WHERE job_id=?", (job_id,))
    db.execute("DELETE FROM jobs WHERE id=?", (job_id,))


def audit(db, action, subject, now):
    db.execute(
        "INSERT INTO audit(action,subject,created_at) VALUES(?,?,?)",
        (action, subject, now),
    )
