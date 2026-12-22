# Operations

## Deployment

One organization, one trusted HR team, one worker, one persistent SQLite volume.
Terminate TLS at an HTTPS reverse proxy and set RECRUITAI_ORIGIN to the exact
public origin. Forward only trusted proxy headers. Set a long random workspace
password through a secret manager. Never expose a passwordless development server
on 0.0.0.0. Rotate a workspace password with a session purge during a maintenance
window. There are no individual user accounts or roles in this release.

Configure proxy body limit 12 MB, request/header timeouts, upload rate limits,
login rate limits, connection limits and a bounded upstream timeout. App upload
limit is 10 MB and 20 pages. Parse jobs run in the worker thread pool, not a durable
queue; long jobs should move to isolated workers before higher load deployment.
Health is /health. Containers run as UID 10001, no Linux capabilities, read-only
filesystem with a writable named volume and bounded /tmp.

## Backup and restore

Use SQLite's online backup API rather than copying only the main database while
WAL writes are active. For example, from a trusted maintenance context:

```python
import sqlite3
with sqlite3.connect('var/recruitai.sqlite3') as source:
    with sqlite3.connect('backup/recruitai.sqlite3') as destination:
        source.backup(destination)
```

Encrypt backups and source disks. Restrict filesystem access to the operator.
Store backups outside the web-served tree. Test restoration in an isolated
environment, verify integrity_check and candidate/run counts, and ensure the
restored service is authenticated before routing traffic. Backups contain profiles,
notes, sessions and snapshot PII. Their retention must match organizational policy.

## Retention and erasure

The application sets no automatic retention period. Agree on one before processing
real CVs. Deleting a candidate or a vacancy in the interface removes the profile and
its entries in stored results, and SQLite overwrites the freed pages (`secure_delete`).
Copies can remain in the write-ahead log until the next checkpoint, in backups and
in downloaded reports. Cover those in the retention procedure. Original PDF bytes are not stored, but uploads exist briefly in memory or
in temporary files.

## Reading scans

Pages without a text layer are read inside the server process by PP-OCRv6 small, on
the CPU. The model files are part of the rapidocr package, so an installation or a
container image is complete without a download at run time. Pages are read one at a
time. The accuracy was measured only on fictional CVs rendered as images, not on real
scans; a person should check every extracted profile.

## Evaluating the reader

Before using it for real decisions, evaluate a consented set of CVs and scans across
layouts and languages: compare extracted fields with human labels and measure skill
precision and recall and duration errors. Repeat this when upgrading rapidocr.

## Scaling and security review

Do not use this SQLite design across replicas, network volumes or multiple tenants.
Introduce organization-scoped Postgres access, individual authentication/RBAC,
durable idempotent job workers, per-user audit identity, object-storage lifecycle
and observability before SaaS deployment. Review dependency advisories, apply
updates, load test, restore test and obtain employer privacy approval before a
public production release. Current verification artifacts cover application
behavior, not a penetration test or certification.
