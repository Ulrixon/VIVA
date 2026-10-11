# Signup with VT email and passcode (task 4.1) — design

Date: 2026-10-10. Owner: Rahil Desai (Sprint 1 task 4.1). Status: approved in chat; spec under review.

## Sources

- `docs/VIVA_Project_Plan_Sprint 1.pdf`, task 4.1: signup with a VT email and a password, with email verification by passcode. Demo: "Walk through VT-email signup, passcode verification, resend, and invalid-code states."
- `docs/Roles and Permissions.pdf` (PR #7), §6.1: the user signs up with a vt.edu email and password and verifies with a passcode; the database trigger creates the `users` row as `student`; any client-sent role is ignored; `app_metadata.role` stays empty. §7 cases 1, 16, 17.
- `database/viva_schema.sql` (PR #7): `handle_new_user` trigger on `auth.users` inserts `public.users` with role `student`; `users.email` has `CHECK (lower(email) LIKE '%@vt.edu')`; roster invites are claimed only when `email_confirmed_at` is set.
- PR #15 (task 4.4, Wei-Ju Li, merged `4bc75ed`): `frontend/src/lib/supabase.ts`, `lib/authErrors.ts`, `pages/LoginPage.tsx`, and the `App.tsx` auth listener.

## Confirmed requirements

1. A new user signs up with a vt.edu email and a password.
2. The user verifies the email with a passcode before registration is complete.
3. The user can request a new passcode (resend).
4. A wrong or expired passcode shows an error and lets the user retry.
5. Signup never sends or sets a role; every new account is a student (enforced by the existing trigger).

## Design

Frontend only. No backend endpoint: Supabase Auth handles signup and verification, and the existing trigger creates the profile.

`frontend/src/pages/SignupPage.tsx`, one component with two steps:

1. **Account.** Email and password fields. `isVtEmail()` rejects non-vt.edu addresses before any request, for a clear message only; the server-side guarantee is the `users.email` CHECK in the signup trigger, which aborts the `auth.users` insert (that server error falls through to the generic message; the client check already explains the rule). Calls `supabase.auth.signUp({ email, password })` with no metadata.
2. **Passcode.** A 6-digit code field. Calls `supabase.auth.verifyOtp({ email, token, type: 'signup' })`. On success Supabase returns a session and `App.tsx`'s existing `onAuthStateChange` listener shows the signed-in view. A **Resend code** button calls `supabase.auth.resend({ type: 'signup', email })`; Supabase's own rate limit applies and its error is shown.

`frontend/src/lib/authErrors.ts` gains `signupErrorMessage(error)` beside `loginErrorMessage`:

| Supabase error | Message |
| --- | --- |
| retryable fetch error | Can't reach the server. |
| `otp_expired` | That code is incorrect or has expired. |
| `weak_password` | That password is too weak. Choose a longer one. |
| `email_address_invalid` | Use your vt.edu email address. |
| `email_address_not_authorized` | We can't send email to this address yet (built-in mailer limit). |
| `over_email_send_rate_limit`, `over_request_rate_limit` | Too many attempts. Wait a minute and try again. |
| anything else | Signup failed. Please try again. |

`frontend/src/lib/signup.ts`: `isVtEmail(email)` — trimmed, case-insensitive, ends with `@vt.edu`, with a non-empty local part.

`App.tsx`: when signed out, render `LoginPage` or `SignupPage` from a local `useState`; no router. `LoginPage` gets an `onSignup` prop and a "Create an account" link; `SignupPage` gets `onBack`.

Re-signup with an unverified email makes Supabase send a new code, so no separate "verify later" screen is needed. With Confirm email on, Supabase answers a signup for an already-confirmed email without an error and sends no email (it does not reveal which emails exist); the passcode step will simply never succeed for that user, who should log in instead.

## Supabase settings

| Setting | Hosted (`mrfgptvywxcdxqyczxwh`) | Local |
| --- | --- | --- |
| Confirm email | On (dashboard screenshot from Rahil, 2026-10-10) | Set `[auth.email] enable_confirmations = true` in the generated `supabase/config.toml` |
| Confirm-signup template contains `{{ .Token }}` | Not possible yet: the dashboard requires custom SMTP before templates can be edited | Set `[auth.email.template.confirmation]` `content_path` to a template containing `{{ .Token }}` |
| Email delivery | Built-in mailer: team members only, low hourly limit | Mailpit (local inbox) |

Until the hosted template contains `{{ .Token }}`, hosted signups receive Supabase's default link email; clicking it still verifies the account. The passcode flow is demonstrated locally.

## Ledger

- Open decision: minimum password rules — Supabase default (6 characters) vs. a stricter policy — interim: Supabase default, set only in Supabase.
- Open decision: collect full name at signup? — yes (trigger reads `raw_user_meta_data.full_name`) / no — interim: not collected; `users.full_name` is nullable and can be added later.
- Open decision: which SMTP provider and who owns it — Resend, Brevo, Gmail app password, or VT mail — interim: built-in mailer; passcode works locally only.
- Dependency: custom SMTP on the hosted Supabase project, then the confirm-signup template with `{{ .Token }}` — Supabase project owner / team.
- Ruling: VT-only enforcement relies on the existing `users.email` CHECK in the signup trigger; the client check is UX only.
- Ruling: no new dependencies (no router, no React Testing Library or jsdom).
- Ruling: `supabase/config.toml` stays generated by `database/init_db.sh` (Anil Kommineni's setup) and is not committed; the process doc gives the local settings.

## Testing

- Vitest unit tests: `isVtEmail` (valid, uppercase, whitespace, other domains, `@vt.edu.evil.com`, empty local part) and `signupErrorMessage` (each mapped code and the fallback).
- Manual check against local Supabase in the browser: non-VT email rejected, signup sends a code to Mailpit, wrong code shows the error, resend sends a new code, correct code signs in, `public.users` row has role `student`.
- `npm run lint`, `npm test`, `npm run build`.

## Deliverables

`frontend/src/pages/SignupPage.tsx`, `frontend/src/lib/signup.ts` (+ test), `frontend/src/lib/authErrors.ts` (+ test), small edits to `App.tsx` and `LoginPage.tsx`, and `docs/auth/signup-process.md` (human-facing process: flow, settings, enforcement, local setup, open items).
