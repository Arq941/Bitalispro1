# Integration center and queue metadata persistence

Admin navigation: Menú administrador > Integración AppSheet.
Page: /integrations/appsheet
Status API: GET /api/admin/integrations/appsheet/status

The page uses the existing authenticated API client. The server validates the active session, current role and audit.view permission. Status data contains aggregate counts only, not clients, operation IDs, payloads or secrets. It is not cached offline. A disabled or unavailable queue is displayed as unknown, not zero.

The read-only status query is disabled unless BITALIS_APPSHEET_QUEUE_STATUS_ENABLED=true. Enable it in a disposable test deployment only after validating and applying the reviewed queue and client crosswalk schema to that test database. The preflight configuration indicator is not a connectivity test. No automatic worker or live sync is implemented.

queue-store.ts persists metadata transitions using a transaction and a revision compare-and-swap. Concurrent enqueues are checked against the existing operation key and payload hash. The adapter rejects production NODE_ENV and requires BITALIS_APPSHEET_QUEUE_TEST_WRITES=true in a test environment. It has no public write endpoint and does not process business data. Use only a disposable database; NODE_ENV alone does not prove isolation.

## Validation checklist

- Generate the MySQL Prisma schema using the existing prepare script; validate both generated schema and TypeScript/build in CI with no production secrets.
- Apply schema only to a disposable database; confirm connection URL points to it.
- Check unauthenticated status request (401), non-admin (403), active admin, revoked session, disabled flag, absent tables, empty queue and populated queue.
- Test concurrent same-key enqueues, differing payload hashes, claims with stale revisions, expiration and confirmed-no-write retries.
- Check responsive dashboard and permission changes, including offline mode.
- Verify an actual encrypted production backup and restore separately before any production migration.
- Do not enable operational synchronization, payment posting, photo transfer or automatic triggers with this milestone.
