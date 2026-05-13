# Firestore Security Rules tests

Unit tests for `firestore.rules` using `@firebase/rules-unit-testing`. Each
test seeds documents with rules disabled, then exercises the rule engine
through an authenticated/unauthenticated context.

## Prerequisites

- Java 11+ (the Firestore emulator is a JVM process)
- Node 20+
- `pnpm install` at the repo root (one-time, picks up this workspace)

## Run

From the repo root:

```bash
pnpm --filter @laundry/rules-tests test
```

This boots the Firestore emulator on port 8080 for the duration of the
test run and tears it down on exit. To run against an already-running
emulator:

```bash
# in one terminal
pnpm --filter @laundry/rules-tests test:noemu

# emulator must be running, e.g. via `pnpm emu` at repo root
```

## What's covered

**Phase 2** (`users.rules.test.ts`)

- `/users/{uid}`
  - read: self ✓ / others ✗ / admin ✓ / unauthenticated ✗
  - create: admin ✓, non-admin ✗, scope check (shopId required for shop),
    uid-must-equal-doc-id, createdBy-must-equal-caller, inactive-admin ✗
  - update: self-allowlist (name/phone/fcmTokens/updatedAt) ✓,
    role/scope/email change blocked, admin can change anything as long as
    role+scope stay consistent
  - delete: admin ✓ / non-admin ✗
- `/system/health` public-read, no-write

**Phase 3**

- `/invoices/{id}` (`invoices.rules.test.ts`)
  - read: admin ✓ / shop owner ✓ / unowned shop ✗ / assigned pickup ✓ /
    unassigned pickup ✗ / assigned plant ✓ / unassigned plant ✗ /
    unauthenticated ✗
  - create: shop owner ✓ / admin ✓ / wrong shop ✗ / pickup ✗ / plant ✗,
    rejects status≠CREATED, amountPaid≠0, paymentStatus≠unpaid,
    invoiceId mismatch, createdBy mismatch, empty items, inactive shop
  - state-machine transitions (T1–T13): role-gated, assignedPickupBoyUid
    required at T1, assignedPlantId required at T3, T11 requires
    amountPaid==netPayable & paymentStatus=settled, illegal jumps and
    regressions rejected
  - partial-payment loop: amountPaid strictly increases, must stay below
    netPayable, paymentStatus=='partial', non-owner shop ✗
  - locked fields: items/totalAmount/shopId/createdBy cannot change
  - assignment locks: assignedPickupBoyUid / assignedPlantId immutable
    once first set
  - delete: admin ✗ / shop ✗ (never)
- `/invoices/{id}/{statusHistory,handovers,payments}/{auto}`
  (`subcollections.rules.test.ts`)
  - append-only across the board: update ✗ / delete ✗
  - byUid must equal caller; byRole must equal caller's role
  - read inherits parent invoice's read permission
  - handovers: stage must be one of the four valid stages
  - payments: amount > 0, method ∈ {cash}, balanceAfter ==
    parent.amountPaid (cross-doc consistency)
- `/counters/{id}` (`counters.rules.test.ts`)
  - read by any active user; unauth ✗; inactive ✗
  - create: shop ✓ / admin ✓ / pickup ✗ / plant ✗, value must be 1, no
    extra fields, inactive ✗
  - update: shop/admin only, exactly +1, rejects +2 / -1 / same / extras
  - delete: ✗
- `/auditLogs/{id}` (`auditLogs.rules.test.ts`)
  - append-only; byUid/byRole must match caller; inactive ✗ / unauth ✗
  - read: admin only (non-admin can't even read their own)
  - update / delete: ✗ even for admin
- `/notifications/{uid}/items/{id}` (`notifications.rules.test.ts`)
  - read: recipient only; non-recipient ✗
  - create: any active signed-in user (cross-user notify); inactive ✗
  - update: recipient only, allowlist [readAt, isRead]; non-recipient ✗
  - delete: recipient only; non-recipient ✗

**Phase 4** (`shops.rules.test.ts`)

- `/shops/{shopId}`
  - create: admin ✓ / non-admin ✗ / shopId mismatch ✗ / bad code ✗ /
    empty commissionRules ✗
  - read: active shop user ✓ / active pickup user ✓ / inactive ✗ /
    unauthenticated ✗
  - update: admin ✓ (commission rules) / non-admin ✗ / shopId change ✗ /
    createdAt change ✗
  - delete: ✗ even for admin

**Phase 5** (`plants.rules.test.ts`)

- `/plants/{plantId}`
  - create: admin ✓ / non-admin ✗ / plantId mismatch ✗ / empty name ✗
  - read: active pickup user ✓ / active shop user ✓ / inactive ✗ /
    unauthenticated ✗
  - update: admin ✓ / non-admin ✗ / plantId change ✗
  - delete: ✗ even for admin

Add more cases as Phase 6+ business logic lands.
