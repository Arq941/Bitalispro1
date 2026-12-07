# Sync queue — non-operational milestone

The state machine and Prisma metadata model are not a running worker. No source or target records are written.

Allowed kinds: CLIENT_CREATE, CLIENT_UPDATE, PHOTO_IMPORT. Financial jobs are intentionally rejected. Operation keys and payload hashes must be stable SHA-256 values. Bind a key to the exact operation identity and approved source revision; never use a name or display sale number.

Persist each transition with a database transaction and compare-and-swap on operationKey + revision. For initial insertion enforce the primary key; an identical replay is a no-op and a different payload hash is a conflict. Convert state-machine epoch milliseconds to Prisma DateTime on persistence and back on read. Use server time, cryptographically random leases, and do not expose tokens in logs. Keep payloads in restricted encrypted staging storage, separate from metadata; this milestone does not implement payload storage.

Only a confirmed no-write temporary failure can retry automatically. Exponential retry begins at 30 seconds; after five attempts the job is moved to DEAD_LETTER. Expired leases, timeouts with uncertain outcomes, validation errors and conflicts must be reviewed before any re-execution. A worker must atomically commit the business operation, durable idempotency receipt and queue completion where feasible; otherwise reconcile the receipt and target state first. Media storage needs a staged, checksum-verified workflow and orphan cleanup. No live payment or sale posting.

Suggested supervision panel: counts by status, age of oldest queued job, last successful run, reviewed exceptions, manual retry only after verified outcome, and no personal details in diagnostics. Enforce roles before exposing job details.

Run `node --test integrations/appsheet/sync-queue.test.mjs` in the repository. Validate generated MySQL Prisma schema and perform staging tests with concurrent claims before migration. Do not merge, apply migration or start workers in production without verified backup/restore and pilot approval.
