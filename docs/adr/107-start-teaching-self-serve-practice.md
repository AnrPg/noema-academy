# ADR 107 · "Start teaching": a learner opens their own tutoring practice from the app

* **Status:** accepted (2026-12-27)
* **See:** ADR 014 (tenants; Δ11: a tutor's practice is self-serve, up to 30 people), 015 (authorisation:
  `org.create_tenant` is a self operation), 049 (the setup checklist), 054 (the institutions area), 073 (spaces and the
  switcher).
* **The owner's decision (2026-12-27):** a student must be able to also be a tutor.

## Context

The server already lets any signed-in person create a tenant of kind `tutor` and become its owner
(`org.create_tenant`), and roles are held per tenant: one account can be a learner in a school and a teacher in a
practice. But no screen called it. A person with no membership saw only the invitation's code field, and the Me menu
only "Join an institution". So nobody could become a tutor from the app.

Schools, centres and universities stay created by the platform (Δ11); a teacher joins them by an invitation with the
role `teacher`, a roster import or the institution's single sign-on (ADR 079).

## Decision

- A screen **Start teaching** at `#/inst/admin/start` (`admin.start`, `open: true`, every role): the practice's name and
  its country (a list named by the browser in the interface language, the interface language's or browser's region
  first, else Greece). It calls `org.create_tenant` with kind `tutor` under an idempotency key, then reads the
  memberships again, chooses the new practice and opens its setup checklist (ADR 049).
- Three ways to it, each shown only while the person teaches nowhere (no space of kind `tutor` or `work`):
  the Me menu (cloud accounts, when the site has institutions on), the space switcher's menu, and a card under the
  invitation code on the empty institutions page.
- Nothing else changes: the person's other memberships and My learning stay as they are; the switcher moves between
  them.

## Consequences

- No new operation, table or migration; the server's rule (30 people, owner + admin roles to the creator) is unchanged.
- Words in `i18n/inst-admin`, `i18n/inst` and `i18n/shell`, in en with el, ru, de, fr drafts.
