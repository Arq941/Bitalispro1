# AppSheet bridge: synthetic preflight

This milestone is source code only; no live endpoint is activated. No database credentials or access to client records are needed.

## Staging configuration

1. Build the integration branch in an isolated staging environment. Run `node --test integrations/appsheet/preflight.test.mjs` and the project typecheck/build. Keep production unchanged.
2. Generate a dedicated random 32-byte key (64 lowercase hex characters), e.g. `openssl rand -hex 32`, locally. Store it only in the staging server environment as `BITALIS_APPSHEET_PREFLIGHT_KEY`. Set `BITALIS_APPSHEET_PREFLIGHT_ENABLED=true` only in staging. Disable or rotate the key when testing is done.
3. In a restricted Apps Script project add `connection-test.gs`. Set script properties `BITALIS_PREFLIGHT_ORIGIN` (the approved staging HTTPS origin without path) and `BITALIS_PREFLIGHT_KEY` to the same dedicated key. Restrict project editor access; script properties are accessible to project editors. Never place keys in sheets, Git, logs or AppSheet client expressions.
4. Run `testBitalisConnection` manually. Expected response: two synthetic rows, one complete and one requiring review, zero writes. Confirm HTTP 401 with an invalid key, HTTP 503 when disabled, HTTP 400 for invalid data, and HTTP 413 for a body exceeding 8 KiB.
5. Do not install recurring triggers yet. Restrict access/rate at the staging ingress. This preflight is stateless and repeatable; no operational tokens, financial records, real client data or database writes are supported.

Endpoint: GET/POST `/api/integrations/appsheet/preflight`. Authorization: dedicated Bearer key. POST accepts only JSON with protocolVersion=1, mode=SYNTHETIC_DRY_RUN and 1–25 records containing exactly externalKey (test- prefix), hasName, hasPhone and hasLocation (booleans). No names, addresses, actual GPS coordinates or photos are needed. Responses expose only aggregate validation counts. Existing operational middleware remains unchanged except for this exact path and these two methods, which are authenticated inside the route.

## Next gate

Confirm the staging smoke test, verify and restore a MySQL backup, then design the durable external identity crosswalk and transactional idempotency before introducing real customer data. Do not enable the preflight route in production until reviewed. No sync or migration is authorized by passing a preflight.
