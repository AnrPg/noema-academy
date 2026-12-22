# ADR 031 · Sign in with Google through Supabase Auth (OAuth with PKCE)

* **Status:** accepted (2026-12-22); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, decision Δ3 (the owner: Google sign-in now).
* **See:** ADR 017 (the cluster), 029 (noema-api verifies Supabase's tokens), docs/API_SERVER.md "Sign in with Google"

## Context

Learners sign in with e-mail and password (Supabase Auth). The owner wants them to be able to use their Google account too,
now; the API (ADR 029) already accepts any Supabase session, whatever signed it in.

## Decision

- Google is a provider of the self-hosted Supabase Auth (GoTrue `GOTRUE_EXTERNAL_GOOGLE_*`, set in the gitops repo with the
  Google OAuth client id and secret, SOPS-encrypted). No Google library in the app: `engine/cloud.js` sends the learner to
  `/auth/v1/authorize?provider=google` with a PKCE challenge (the verifier stays in this tab's sessionStorage) and, back with
  `?code=…`, exchanges it at `/auth/v1/token?grant_type=pkce`; the parameters are removed from the address.
- The button shows only when the server's public settings (`/auth/v1/settings`) list Google, so the app works unchanged
  before the provider is switched on and on a server without it.
- The button carries Google's "G" mark (Google's sign-in branding: white button, grey border, the mark in its own
  colours) and stands in three places: the sign-in and sign-up form, next to "Sign in / create a cloud account" on the
  start screen, and under "New profile", since signing in with Google also creates the cloud account (owner, 2026-12-22).
- A failed return (`?error=…`) is shown once in the sign-in form (`err.auth.oauth_failed`, every UI language).
- A Google account with the same verified e-mail as an existing account signs in to that account (Supabase links
  identities by verified e-mail).

## Consequences

- Google's OAuth client lists one redirect URI, `<supabaseUrl>/auth/v1/callback`; every address the app is served at must
  be in `GOTRUE_URI_ALLOW_LIST`.
- While the Google app is in "Testing" mode only its listed test users can sign in; publishing it needs Google's review of
  the consent screen (name, logo, policy and terms pages: `/policy`, `/terms`).
