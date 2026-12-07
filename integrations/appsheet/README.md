# AppSheet integration — historical migration safety

## Current stage

This branch contains read-only Apps Script utilities. No production migration, financial posting, webhook or synchronization trigger is enabled. Keep AppSheet as the operational source until reconciliation and cutover are approved.

## External identity contract

| Source tab | External key | Target concept |
|---|---|---|
| CLIENTES | ID_CLIENTE, fallback IDCLIENTE | Client |
| VENTAS | ID_V | Sale; Credit where applicable |
| COBROS | ID_CC | Historical Payment or CollectionVisit, after classification |
| VENTA DET PROD | ID_P | SaleItem |
| PLAN_PAGOS | ID_CUOTA | PaymentSchedule |
| CLIENTE_FOTOS | ID_FOTO | ClientMedia |
| SEGUIMIENTO_CLIENTES | ID_SEGUIMIENTO | ClientVisit or follow-up |
| OPORTUNIDADES | ID_OPORTUNIDAD | Commercial opportunity; map to renewal only when semantically appropriate |
| PRODUCTO | ID_PROD | Product |

Use a durable crosswalk keyed by source system + entity + external key. Never use row numbers, customer names or sale display numbers as identities. Conflicting or duplicate keys are quarantined. Keep source hashes, import status and target IDs in a restricted datastore, not in Git.

## Financial safeguards

- Preserve archived and void flags independently. An archived row is not necessarily a void payment. Never infer cancellation or active status from blank fields.
- Zero-amount collection events must not create Payment records. Positive amounts are only payment candidates until verification of status, archival policy, linked credit, payment type and original timestamp. Blank, negative, invalid or contradictory data require review.
- Historical data must not be replayed through live sale approval or payment registration: these can affect inventory, credit, commissions, cash sessions and other balances.
- Initial migration: isolated staging environment, verified MySQL backup and restore test, reconcile opening balances per credit, compare historical payments, review currency/decimal precision and document every exception.
- Do not regenerate historical installments blindly: preserve source schedules and identify missing historical dates/amounts separately.
- Resolve product and employee mappings before financial writes. Never silently invent phone numbers, names, sale IDs, dates or addresses.
- Existing target customer matching must be reviewed; a matching name/phone is not an identity guarantee.

## Phase 1 and 2 execution

1. Use the authorized source workbook's Apps Script project, or a dedicated restricted project.
2. Add audit.gs and reconcile.gs. Configure BITALIS_SOURCE_SPREADSHEET_ID in Script Properties. Do not put identifiers, credentials or customer data in public Git.
3. Run auditAppSheetSource and reconcileAppSheetSource manually. Only aggregate metrics are logged. Internal reconciliation output contains record identifiers and must remain private.
4. Review exceptions in a private reconciliation worksheet with authorized staff. The scripts never accept or apply candidates automatically.
5. Run the independent classifyCollections_ fixture checks before relying on the classifier.
6. Verify that the actual AppSheet editor uses the identified workbook and current tables.

## Planned bridge

Create a scoped integration identity, HTTPS endpoint, payload schema and stable operation idempotency key; implement replay protection, request limits, audited transactions and conflict handling. Start with a read-only health/preflight endpoint and synthetic data. Then sync clients in staging. Migrate private media with authenticated storage, correct client associations and checksums. Handle finances separately under verified backup and reconciliation gates. Add bidirectional synchronization only after defining field ownership, versioning and loop prevention.

Existing /api/clients, /api/sales and /api/payments routes are intended for operational workflows and must not be assumed to be safe historical import endpoints.

## Acceptance gates

- Source binding confirmed; all unresolved and contradictory links reviewed or quarantined.
- Backup actually generated, encrypted, retrieved and restored in a test environment.
- Target schema and user/product mappings verified.
- Historical financial totals and active balances reconcile to cent-level accuracy.
- Repeating an identical import creates zero duplicate rows and zero additional financial effects.
- Historical archive status, private media authorization and access roles validated.
- Pilot on a limited dataset, approval and rollback plan before production cutover.
