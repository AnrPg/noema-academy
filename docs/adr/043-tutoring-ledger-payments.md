# ADR 043 · A tutor's ledger: charges, lesson packages, payments through a provider, refunds and the balance

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan T1-TUT (PR 15, second part).
* **See:** ADR 042 (tutoring: clients, bookings, the cancellation policy), TD-15 (online payment vendors)

## Context

A tutor charges each client for lessons, sells packages of lessons at one price, charges a share of a lesson cancelled
late, receives money and sometimes gives some back. The owner asked (phase 2 plan, 2026-12-22) to build as if online
payments existed: a PaymentProvider port with a registry of adapters, several at once, and a record-only adapter now;
real vendors come later (TD-15). Money must never be a float, and a record of money must never be rewritten.

## Decision

- **Money** is an integer of the currency's minor units (cents) with its ISO 4217 code; a balance is per currency.
- **The ledger** (`inst.tutor_ledger`, `020_payments.sql`) is append-only: charges (a lesson, a late cancelling, a
  package, other), payments and refunds. No update or delete grant, no such policy; a mistake is put right by a new
  entry. The balance is worked out from it: owed = charged − paid + refunded (below zero: the client is in credit).
- **Charges** (`tutor.record_charge`): a lesson or a late cancelling names its booking, of that client, and a booking
  is charged once (a unique index). A lesson needs a confirmed booking; a late cancelling, a booking cancelled late.
  With no amount, a lesson is covered by the client's package that expires first, at 0, and a late cancelling is the
  tutor's policy's percent of the lesson's price given in the call, rounded to the minor unit.
- **Lesson packages** (`tutor.add_package`): a number of lessons at one price, charged at once, with an optional
  expiry. The trigger refuses a covered lesson past the package's lessons or expiry (under an advisory lock per
  package, so two at once cannot both take the last lesson).
- **Payments and refunds** (`tutor.record_payment`, `tutor.refund`) go through a `PaymentProvider` of the registry,
  `manual` by default: settled, the entry is written; pending, nothing is written and `PaymentPending` says the
  provider was asked (its notification will settle it, TD-15); failed, the call is refused and audited. `manual`
  records money the tutor received themselves (cash, a bank transfer, a card on their own terminal), settled at once.
  A refund gives back a payment of the client, in its currency, through the provider that took it, never more than was
  paid (the trigger sums the refunds under an advisory lock per payment); with no amount, all that is left.
- **Who:** only the client's own tutor writes, in their own name (a trigger checks the client's tutor; the policies the
  writer); the tutor, the client's learner, the paying guardian and the tenant's managers read (`tutor.get_balance`:
  balances, packages with the lessons left, every entry). The client's learner is copied onto each row by the trigger,
  so the generated policies can name them.
- **Erasure:** a client with ledger entries or packages is kept for tax law, anonymised, until the retention category
  `tutor_ledger` has passed (ADR 023, changed 2026-12-23); a client without them goes with everything.
  This ledger is a record for the tutor and their client, not the tutor's bookkeeping; invoices the law makes them keep
  stay in their own accounts.
- Every change and refusal is audited; `ChargeRecorded`, `PaymentRecorded`, `RefundRecorded` and `PaymentPending`
  carry ids only.

## Consequences

- A vendor's adapter joins the registry the day the owner subscribes to one, with its notification route (TD-15); the
  provider is called inside the unit of work today, which suits `manual`; a vendor that redirects the payer answers
  pending and settles by its notification.
- The screens come in UI-2 (PR 19); reminders, `.ics` files and the parent's progress report in PR 15's next part.
- The screens (UI-2): the client's ledger with its balance per currency, packages and entries, and the forms of a
  charge, a payment received (`manual`), a refund and a package; amounts are typed in the currency's units and sent in
  minor units (Intl's digits of the currency).
- Phase 2 review, round 1 (S2-08, S2-17): a payment or a refund runs in three steps, the checks in a first unit of
  work, the provider's call with no transaction open, and the entry in a second unit of work that checks again (a
  refund's limit included); the entry's id, also the reference the provider is given, is derived from the caller's
  Idempotency-Key, so a retry after a failed commit reaches the vendor with the same reference and records the entry
  once, and the event's id follows the entry's.
- The share charged for a late cancelling is fixed on the booking when it is cancelled (`charge_percent`), and
  `tutor.record_charge` and a replay of `tutor.cancel` use it, never the policy of the day.
- A vendor's intent rows, settled from its notification, come with the first vendor adapter (TD-15); until then a
  pending answer writes nothing, as before.
- Phase 2 review, round 2 (R2-S2-06): the provider is always given the entry's own id as its reference, never the
  caller's `reference`, which stays on the entry as the tutor's note (a bank-transfer note). Refunds of one payment run
  one after another in the API, so a second refund checks what is left only once the first is written and two refunds
  never both reach a vendor for the same money; this holds while the API runs one replica, and the intent rows of TD-15
  replace it before a second.
- Phase 2 review, round 2 (R2-S2-07): what an erasure keeps of an erased client's books keeps no free text: a kept
  booking's cancellation reason is blanked, and a `manual` entry's reference (the tutor's own note) is removed; a
  vendor's opaque reference stays. Bookings cancelled late before `charge_percent` existed were given, once, their
  tutor's current share (`032_features_r2.sql`, recorded in `inst.schema_backfills`).
