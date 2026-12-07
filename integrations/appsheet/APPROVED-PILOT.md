# Approved client pilot — local staging only

The earlier rollback pilot passed in isolated GitHub Actions. This milestone adds a creation-only transaction that persists the Client, AppSheetClientLink and completed AppSheetSyncJob together. Repeating an identical approved record is a no-op; a changed payload or possible existing identity requires manual review. It never applies updates or merges automatically.

The input is a reviewed batch of 1–10 records with exactly externalKey, firstName, lastName, phone, latitude, longitude, approved. The reviewer must verify the full original name and explicitly approve the record. No name splitting or invented defaults. Existing names and phones are compared conservatively. Duplicate identities within a batch stop the batch. Do not send real customer data to GitHub Actions or commit it.

For now only core client fields are included. Original address, photo, sales, credit, payment, assignments, archival status and other fields are not transferred. Created records are PROSPECT with customerType APPSHEET_PILOT in the disposable database; this is not an operational status mapping. No production writes are supported. The entry point requires the explicit test flag, non-production NODE_ENV and local MySQL database bitalis_appsheet_test. Use an isolated database, never a forwarded production tunnel.

GitHub Actions runs approved-client-pilot-ci.mjs with synthetic records and verifies create, replay, conflict review, input rejection and persisted identity. No private data or production secrets are used.

The next gates are: verify new CI result, run an HTTP smoke test against the preflight endpoint, confirm production backup/restore, secure staging environment and actual AppSheet source binding. Any real-data pilot requires authorized private handling, reviewed mapping of all required fields and explicit environment verification. Do not merge or deploy this branch as an operational integration yet.
