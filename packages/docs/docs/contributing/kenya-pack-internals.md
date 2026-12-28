---
sidebar_position: 60
sidebar_label: Kenya pack internals
---

# Kenya pack internals

This page is for contributors who change the Kenya country pack: where the code lives, the operations it registers,
the payment and ERPNext flows, and how to test them. To *use* these operations from your app, see the
[Kenya reference pack](/docs/country-packs/kenya).

## Key directories in `packages/server/src/`

```
country-pack/kenya/        — Kenya operation handlers and external API clients
  afyalink.ts              — AfyaLink HIE client (facility/practitioner lookup)
  erpnext.ts               — ERPNext billing API client
  mpesa.ts                 — Safaricom M-Pesa Daraja API client
  sha.ts                   — SHA claims submission and status check
  idsr.ts                  — IDSR disease notification handler
  khis-export.ts           — MOH 505 / DHIS2 aggregate export
  capture-preauthorization.ts
  record-insurance-payment.ts
  post-patient-payment.ts
  push-to-erpnext.ts
  mpesa-callback-handler.ts
  afiax-pay-callback-handler.ts

fhir/operations/           — FHIR operation handlers (request parsing, auth, response shaping)
  verify-facility-authority.ts
  submit-national-claim.ts
  check-coverage.ts
  capture-preauthorization.ts
  record-insurance-payment.ts
  post-patient-payment.ts
  push-to-erpnext.ts

fhir/routes.ts             — FHIR operation route registration
app.ts                     — Express app, Kenya callback routes
```

## Kenya pack FHIR operations

All operations are FHIR `$`-operations registered at the instance or type level. They are authenticated via Bearer token and run inside a project context.

### Facility / practitioner

| Operation | Route | Handler |
|---|---|---|
| `$verify-facility-authority` | `POST /Organization/:id/$verify-facility-authority` | Validates facility against AfyaLink HIE |

### Coverage / insurance

| Operation | Route | Description |
|---|---|---|
| `$check-coverage` | `POST /Coverage/:id/$check-coverage` | SHA eligibility check |
| `$capture-preauthorization` | `POST /Coverage/:id/$capture-preauthorization` | Records a private insurer pre-auth approval — creates `Claim` (use: preauthorization) + `ClaimResponse` |

### Claims

| Operation | Route | Description |
|---|---|---|
| `$submit-national-claim` | `POST /Claim/:id/$submit-national-claim` | Submits to SHA Claims API |
| `$record-insurance-payment` | `POST /Claim/:id/$record-insurance-payment` | Records insurer payment — creates `ClaimResponse`, syncs to ERPNext |
| `$post-patient-payment` | `POST /Claim/:id/$post-patient-payment` | Posts patient payment (cash / card / M-Pesa manual / M-Pesa STK / Afiax Pay) |
| `$push-to-erpnext` | `POST /Claim/:id/$push-to-erpnext` | Idempotent sync of all unpushed payments to ERPNext |

### Disease surveillance

| Operation | Route | Description |
|---|---|---|
| `$report-idsr-case` | `POST /Condition/:id/$report-idsr-case` | Sends immediate IDSR notification to KHIS |
| `$export-moh-505` | `POST /Group/:id/$export-moh-505` | Exports MOH 505 aggregate to DHIS2 |

### Webhook callbacks (unauthenticated, project-scoped)

| Route | Description |
|---|---|
| `POST /api/kenya/mpesa-callback/:projectId` | M-Pesa STK push result callback |
| `POST /api/kenya/afiax-pay-callback/:projectId` | Afiax Pay payment status callback |

## Patient payment flow

`$post-patient-payment` accepts five payment methods. Synchronous methods (cash, card, mpesa-manual) return immediately with `status: confirmed`. Asynchronous methods (mpesa-stk, afiax-pay) return `status: pending` and complete via callback.

```
POST /Claim/:id/$post-patient-payment
{
  "method": "mpesa-stk",    // cash | card | mpesa-manual | mpesa-stk | afiax-pay
  "amount": 2500,
  "currency": "KES",
  "phone": "0712345678"     // required for mpesa-stk and afiax-pay
}
```

**Async flow:**

1. `$post-patient-payment` creates a `PaymentNotice` with `status: pending` and stores the gateway reference (M-Pesa `CheckoutRequestID` or Afiax Pay `payment_request_id`) in `PaymentNotice.identifier`
2. The gateway calls the callback endpoint when payment completes
3. The callback handler searches for the `PaymentNotice` by gateway reference, updates it to `confirmed`/`failed`, and (if confirmed) creates an ERPNext payment entry

**Project secrets required for M-Pesa STK** (set in the Afiax app → Admin → Project → Secrets):

| Secret name | Description |
|---|---|
| `mpesaConsumerKey` | Daraja API consumer key |
| `mpesaConsumerSecret` | Daraja API consumer secret |
| `mpesaShortCode` | PayBill / Till number |
| `mpesaPasskey` | Lipa na M-Pesa passkey |

**Project secrets required for Afiax Pay:**

| Secret name | Description |
|---|---|
| `afiaxPayBaseUrl` | Afiax Pay API base URL |
| `afiaxPayApiKey` | API key |
| `afiaxPaySecretKey` | API secret |

## ERPNext billing integration

ERPNext integration is opt-in per project. Enable it by setting `erpnextEnabled: true` in project settings and adding these project secrets:

| Secret name | Description |
|---|---|
| `erpnextBaseUrl` | ERPNext instance URL (e.g. `https://erp.example.com`) |
| `erpnextApiKey` | ERPNext API key |
| `erpnextApiSecret` | ERPNext API secret |
| `erpnextCompany` | ERPNext company name (exact match) |

When ERPNext is configured, the Kenya pack maintains a billing snapshot on `Claim.extension` (via `KenyaErpNextSubmissionExtension`). The snapshot tracks the Sales Invoice name, total, per-payment entries, and remaining patient due. Use `$push-to-erpnext` to retry any payments that failed to sync.

## FHIR extensions defined in `@medplum/core`

All Kenya-specific FHIR extensions are defined in `packages/core/src/kenya.ts` and exported from `@medplum/core`. The key ones:

| Extension | Resource | Purpose |
|---|---|---|
| `KenyaErpNextSubmissionExtension` | `Claim` | ERPNext billing snapshot (invoice, payments, patient due) |
| `KenyaPrivateInsurancePreauthorizationExtension` | `Coverage` | Pre-auth code, validity window, approved procedures |
| `KenyaPatientPaymentExtension` | `PaymentNotice` | Payment method, gateway reference, transaction ref, status |
| `KenyaNationalClaimSubmissionExtension` | `Claim` | SHA submission reference, status, last checked |
| `KenyaFacilityAuthorityExtension` | `Organization` | AfyaLink verification status and MFL code |

Helper functions (`buildKenyaErpNextSubmissionExtension`, `getKenyaErpNextSubmissionSnapshot`, etc.) are co-located in `kenya.ts` and follow the build/get naming convention.

## Running tests

```bash
# Core library (shared types and helpers)
cd packages/core && npx jest --runInBand

# Server — all Kenya pack tests
cd packages/server && npx jest src/country-pack/kenya/ --runInBand

# Server — specific test file
cd packages/server && npx jest src/country-pack/kenya/post-patient-payment.test.ts --runInBand

# TypeScript typecheck (no emit)
cd packages/core && npx tsc --noEmit
cd packages/server && npx tsc --noEmit
cd packages/app && npx tsc --noEmit
```

Kenya handler tests (`*.test.ts` in `country-pack/kenya/`) are pure unit tests — no database, no real HTTP. External services (ERPNext, M-Pesa, AfyaLink) are mocked with `jest.mock('node-fetch')`. The `createAuditEvent` utility must also be mocked in any test that exercises a handler, because it calls `getConfig()`:

```typescript
jest.mock('../../util/auditevent', () => ({
  createAuditEvent: jest.fn(() => ({ resourceType: 'AuditEvent', entity: [] })),
  AuditEventOutcome: { Success: '0', MinorFailure: '4', MajorFailure: '8' },
  OperationInteraction: { code: 'operation' },
  RestfulOperationType: { code: 'rest' },
}));
```

## Adding a new country pack

1. Create `packages/server/src/country-pack/<country>/index.ts` — defines the pack and its operations
2. Register operations in `packages/server/src/fhir/routes.ts`
3. Define country-specific FHIR extensions and constants in `packages/core/src/<country>.ts`
4. Add OperationDefinition JSON files to `country-packs/<country>/`
5. Follow the Kenya pack as the reference: every handler takes a typed input object, returns a typed result, is fully testable in isolation, and writes a `Task` + `AuditEvent` on every invocation

See [Country packs](/docs/country-packs) for the full country pack contract.
