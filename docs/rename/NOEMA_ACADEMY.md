# The rename to Noema Academy: the whole plan

Prepared 2026-12-23. Nothing here changes the app before the production release. The switch is ONE pull request
(`python3 tools/rename/academy.py apply`) plus the cluster, e-mail and Google steps below, done on release day in the
order of §6. The account steps of §4 can be done any time before, because they add records and change nothing live.

## 1. What changes and what stays

| What | Before | After |
| --- | --- | --- |
| Name people read | Noema Academy (since ADR 032) | the same; the last places that still said `noema-lite` (e-mail footers, /policy, /terms, plugin display name, README title) say Noema Academy |
| Repository | AnrPg/noema-lite | AnrPg/noema-academy (GitHub redirects the old address) |
| npm package, connector server name, plugin ids and zips | `noema-lite` | `noema-academy` (tools keep their `noema_*` names; Claude Code subagents become `noema-academy:<role>`) |
| Backup files | `noema-lite-backup_…json` | `noema-academy-backup_…json`; old files are still restored (old format, like `learning-quest-backup`) |
| JSON Schema `$id`s, xAPI IRIs, problem types | `https://noema-lite.netlify.app/…` | `https://noema-academy.com/…` (generated contract types regenerated) |
| Weblate projects, telemetry scope, guide folders | `noema-lite…` | `noema-academy…` |
| Browser databases on devices (IndexedDB `noema-lite`, `noema-lite-search`) | | **kept**: renaming them copies every device's data for no reader |
| Kubernetes objects (noema-api, noema-sb-db, noema-stg-…) | | **kept**: Flux prunes, so a renamed database or volume would come back EMPTY. Only hosts and texts change |
| Images `ghcr.io/anrpg/noema-api`, `noema-web` | | **kept** (no "lite" in them) |

## 2. Addresses

All are DNS-only (grey cloud) CNAMEs to `prod.gata.4kq.net`; the cluster issues one Let's Encrypt certificate per host
(HTTP-01), so no wildcard and no orange cloud.

| Host | Serves | Replaces |
| --- | --- | --- |
| `noema-academy.com` | app + connector (`/mcp`), production | noema.anr.4kq.net (release kit), noema-lite.netlify.app |
| `www.noema-academy.com` | redirect to the apex | |
| `api.noema-academy.com` | institutions API, production | api.noema.anr.4kq.net |
| `auth.noema-academy.com` | Supabase gateway: sign-in, data, storage (the live database) | noema-api.4kq.net, **kept as an alias** until Google and every client moved |
| `staging.noema-academy.com` | app + connector, staging | noema-staging.anr.4kq.net |
| `api-staging.noema-academy.com` | institutions API, staging | api.noema-staging.anr.4kq.net |

## 3. E-mail

* **Sending:** `no-reply@noema-academy.com`, name "Noema Academy", through Brevo, with the domain authenticated (Brevo
  code TXT, DKIM, DMARC; Brevo no longer needs an SPF record). Two senders use it:
  * Supabase Auth (sign-up, magic link, reset, invite, e-mail change): Brevo's SMTP relay, `smtp-relay.brevo.com:587`,
    user = the Brevo login, password = a Brevo **SMTP key** (not the API key). Secret `noema-sb-smtp`.
  * The worker (notifications, ADR 033): Brevo's API, `NOEMA_MAIL_FROM="Noema Academy <no-reply@noema-academy.com>"`
    (today `no-reply@palee.app`). Secrets `noema-stg-mail` and, for production, `noema-mail`.
* **Receiving:** Cloudflare Email Routing forwards `support@` and `privacy@noema-academy.com` to the owner's inbox
  (it adds its own MX and SPF records; nothing else receives mail on the domain).
* **Auth's own templates:** today `noema-sb-auth` sets no `GOTRUE_MAILER_TEMPLATES_*`, so sign-in mails are GoTrue's
  plain English defaults, not `cloud/email/*.html`. The release PR serves them at `/email/<name>.html` and the cluster
  points GoTrue at them (§5).

## 4. The owner's steps (any time before release; nothing live changes)

**Cloudflare, DNS** (dash.cloudflare.com → noema-academy.com → DNS → Records → Add record), six records, each:
type CNAME, proxy status **DNS only** (grey cloud), target `prod.gata.4kq.net`, names:
1. `@` 2. `www` 3. `api` 4. `auth` 5. `staging` 6. `api-staging`

**Cloudflare, Email Routing** (noema-academy.com → Email → Email Routing):
7. Get started → let it add its MX and TXT records.
8. Destination addresses → add your own inbox and click the link in the mail Cloudflare sends.
9. Routing rules → Custom addresses → `support` → Send to your inbox; again for `privacy`.
   (Optional, while Brevo checks the sender: a third one, `no-reply`, so Brevo's code reaches you; delete it after.)

**Brevo** (the same account as the staging key):
10. Senders, Domains & Dedicated IPs → Domains → Add a domain → `noema-academy.com` → Authenticate. Let Brevo connect to
    Cloudflare, or copy its Brevo-code TXT, the two DKIM CNAMEs and the DMARC TXT into Cloudflare DNS (DNS only).
11. Senders → Add a sender → name `Noema Academy`, e-mail `no-reply@noema-academy.com`.
12. SMTP & API → SMTP tab → Generate a new SMTP key, name `noema-auth`. Do not paste it in a chat: give it to the Mac
    session when it asks (it goes into SOPS, secret `noema-sb-smtp`). Note your SMTP login shown on that page.

**Google Search Console** (signed in as the Google account that owns the Cloud project `noema-academy`):
13. Add property → **Domain** → `noema-academy.com` → copy the TXT record into Cloudflare DNS → Verify.

**Google Auth Platform** (console.cloud.google.com → project `noema-academy` → Google Auth Platform):
14. Branding: app name `Noema Academy`; user support e-mail = your Google account (Google only accepts the account or a
    Google Group it manages, so not support@); app home page `https://noema-academy.com`; privacy policy
    `https://noema-academy.com/policy`; terms `https://noema-academy.com/terms`; authorised domains: add
    `noema-academy.com` (keep `4kq.net` while the old address is in use); developer contact `support@noema-academy.com`.
    A logo is optional and is what makes Google review the branding (2–3 working days, after the site is live).
15. Clients → the web client → Authorised JavaScript origins: add `https://noema-academy.com` and
    `https://staging.noema-academy.com`; Authorised redirect URIs: add `https://auth.noema-academy.com/auth/v1/callback`
    (keep the noema-api.4kq.net one until §6 step 9).
16. On release day, after the site answers on noema-academy.com: Audience → **Publish app** (only openid/e-mail/profile
    are asked, so no app review), then Branding → submit for verification if you added a logo.

## 5. The cluster's steps (thread "Implement institutions plan phases", from the Mac)

Object names stay; only hosts and texts change (see /mnt/project-files/rename/cluster-inventory.md).
1. Ingresses: add the new hosts NEXT TO the old ones (each its own TLS secret): web prod `noema-academy.com` +
   `www` (redirect), api prod `api.noema-academy.com`, gateway `auth.noema-academy.com` (+ `noema-api.4kq.net`),
   stg-web `staging.noema-academy.com`, stg-api `api-staging.noema-academy.com`.
2. Gateway/API CORS and site lists, `NOEMA_SITE_URL(S)`, storage `API_EXTERNAL_URL`: the new hosts (old ones kept
   until step 9).
3. `noema-sb-auth`: `API_EXTERNAL_URL=https://auth.noema-academy.com/auth/v1` (also the OAuth issuer of the connector),
   `GOTRUE_SITE_URL=https://noema-academy.com`, `GOTRUE_URI_ALLOW_LIST` = the new app hosts `/**` (drop netlify),
   Google redirect `https://auth.noema-academy.com/auth/v1/callback`; `GOTRUE_MAILER_TEMPLATES_{CONFIRMATION,INVITE,
   MAGIC_LINK,RECOVERY,EMAIL_CHANGE,REAUTHENTICATION}=https://noema-academy.com/email/<name>.html` and
   `GOTRUE_MAILER_SUBJECTS_*` from `i18n/email/en.arb`.
4. Secret `noema-sb-smtp`: `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER`=Brevo login,
   `SMTP_PASS`=the `noema-auth` SMTP key, `SMTP_ADMIN_EMAIL=no-reply@noema-academy.com`, `SMTP_SENDER_NAME=Noema Academy`.
5. Secrets `noema-stg-mail` / `noema-mail`: `NOEMA_MAIL_FROM=Noema Academy <no-reply@noema-academy.com>`.
6. Texts: README, release/RELEASE.md, grafana alerts, tools/noema-*.sh mention `noema-lite` (the repository's name).
   Moving the folder `noema-lite/` → `noema-academy/` is optional and safe only if every object keeps its name.
7. Gitea repository and the Mac's clone: rename if wanted; Flux's GitRepository URL changes with it.

## 6. Release day, in order

1. §4 done; `dig noema-academy.com` etc. answer the CNAME.
2. Cluster §5 steps 1–2 (new hosts beside the old); certificates issued (`kubectl get certificate`).
3. Release branch: `python3 tools/rename/academy.py apply` (rewrites, patches, regenerates, then runs every check;
   then `bash tests/run_e2e.sh`), plus the two small additions not done by the script: build.py serves
   `cloud/email/*.html` at `/email/`, and /policy names `privacy@noema-academy.com` as the contact. Merge.
4. GitHub: Settings → rename the repository to `noema-academy`; update the Mac's remote
   (`git remote set-url origin https://github.com/AnrPg/noema-academy.git`) and this Claude project's repository list.
5. Images build from the renamed repository; staging gets them; check `https://staging.noema-academy.com/healthz`.
6. Cluster §5 steps 3–5 (auth, SMTP, mail), then a sign-up and a password reset on staging: the mail comes from
   no-reply@noema-academy.com with the Noema Academy template.
7. Production release (tag) as already planned; Google §4 step 16 (Publish app).
8. Connector and plugins: remove the old connector in Claude, add `https://noema-academy.com/mcp`; reinstall the
   plugin zips and skills (`python3 tools/build.py skill plugins`). On the Mac, `mv data/noema-lite.db data/noema-academy.db`.
9. Weeks later: drop the old hosts (noema-api.4kq.net, *.anr.4kq.net) from ingresses, CORS, Google and the allow list.

## 7. The script

`python3 tools/rename/academy.py plan | apply | verify [--quick]` (tools/rename/academy.py). Plain string rules,
most specific first: hosts (also their regular-expression spelling), the visible name in legal pages, e-mails and plugin
display names, then the identifiers. It protects the device databases, patches the old-format readers
(`OLD_FORMATS`, `LEGACY_BACKUP_FORMATS`), writes the next ADR from docs/rename/ADR_DRAFT.md and points ADR 032 to it,
regenerates the contracts, the OpenAPI/SDK and the e-mails, lists the agent-doc sentences that changed only by the name
as merged in docs/audits/directives_review.json (CLAUDE.md's rule; the owner's rename request is the approval) and
refreshes the register, then `verify` fails on any old name outside its allow-list and runs the repository's checks.

## 8. Trial (2026-12-23, on main 44072c7, throwaway branch, not pushed)

`apply` changed 417 files (1,918 lines in, 1,766 out), wrote ADR 053, listed the agent-doc sentences changed only by
the name as merged, and `verify` found no old name outside the allow-list. Passed: typecheck, lint, prettier, unit
tests, generator goldens, build, `build.py site bundle skill plugins`, `doc_directives.py --check`,
plan_institutions, compliance_file, i18n check, i18n tests, weblate_tools. `tests/adr_index.py` failed only on a gap
that main already has (ADR 051 missing), which another thread is expected to fill. The browser suites connector,
shell, e2e and sharing passed after one fix: the first run kept the connector's server name `noema-lite` by
mistake (a protected token was too broad); the third run renames it. Re-run `plan` on release day: the
counts grow with whatever main gains until then, and the rules cover new text of the same kinds.
