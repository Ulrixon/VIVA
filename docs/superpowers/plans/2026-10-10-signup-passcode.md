# Signup with VT Email and Passcode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-out user can create a VIVA account with a vt.edu email and password, verify it with the 6-digit emailed passcode (with resend and invalid-code errors), and land signed in.

**Architecture:** Frontend only. `SignupPage` calls Supabase Auth (`signUp`, `verifyOtp` type `signup`, `resend`) through the existing `lib/supabase.ts` client; the existing `handle_new_user` trigger creates the `student` profile and enforces vt.edu server-side. `App.tsx` switches between login and signup with local state.

**Tech Stack:** React 19, TypeScript, Tailwind 4, `@supabase/supabase-js` ^2.117.3, Vitest 3.

**Spec:** `docs/superpowers/specs/2026-10-10-signup-passcode-design.md`

## Global Constraints

- No new dependencies (no router, no React Testing Library, no jsdom).
- Signup sends no role and no user metadata: `signUp({ email, password })` only.
- The client vt.edu check is UX only; never remove or weaken the `users.email` CHECK.
- Do not commit `supabase/config.toml` or anything under `supabase/`.
- Match `LoginPage.tsx` styling, `noValidate` form, `role="alert"` error box, and `submitting` disabled state.
- Error copy is exactly the spec table's messages.

## Review Focus

1. Email typed with spaces or capitals (` Name@VT.EDU `): accepted, and the same trimmed value is used for `signUp`, `verifyOtp`, and `resend` — Task 1 tests `isVtEmail`; Task 2 manual check uses this input.
2. Lookalike domains (`a@vt.edu.evil.com`, `a@evt.edu`, `@vt.edu`): rejected before any request — Task 1 tests.
3. Pasted code with spaces (`123 456`): whitespace stripped before `verifyOtp` — Task 2 manual check.
4. Double-clicking Create account / Verify / Resend: buttons disabled while a request is pending, so no duplicate emails — Task 2 manual check.
5. User typed the wrong email: step 2 has "Use a different email", returning to step 1 with the email kept — Task 2 manual check.

---

### Task 1: VT email check and signup error messages

**Files:**
- Create: `frontend/src/lib/signup.ts`, `frontend/src/lib/signup.test.ts`
- Modify: `frontend/src/lib/authErrors.ts` (add a function; leave `loginErrorMessage` unchanged)
- Test: `frontend/src/lib/authErrors.test.ts`

**Interfaces:**
- Produces: `isVtEmail(email: string): boolean` from `lib/signup.ts`; `signupErrorMessage(error: AuthError): string` from `lib/authErrors.ts`.

- [ ] **Step 1: Write the failing tests**

`signup.test.ts`:
- `isVtEmail` true for `hokie@vt.edu`, `Hokie@VT.EDU`, `  hokie@vt.edu  `.
- false for `hokie@gmail.com`, `hokie@vt.edu.evil.com`, `hokie@evt.edu`, `@vt.edu`, `hokie@`, `''`.

`authErrors.test.ts` (build errors with `new AuthApiError(message, status, code)` and `new AuthRetryableFetchError(message, status)` from `@supabase/supabase-js`):
- `otp_expired` → `'That code is incorrect or has expired.'`
- `weak_password` → `'That password is too weak. Choose a longer one.'`
- `email_address_invalid` → `'Use your vt.edu email address.'`
- `email_address_not_authorized` → `"We can't send email to this address yet."`
- `over_email_send_rate_limit` and `over_request_rate_limit` → `'Too many attempts. Wait a minute and try again.'`
- retryable fetch error → `"Can't reach the server. Check your connection and try again."`
- `unexpected_failure` → `'Signup failed. Please try again.'`

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npm test`
Expected: FAIL (`isVtEmail` / `signupErrorMessage` not exported).

- [ ] **Step 3: Implement**

`isVtEmail`: trim, lowercase, regex `^[^\s@]+@vt\.edu$`. `signupErrorMessage`: same shape as `loginErrorMessage` (retryable check first, then `switch (error.code)`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd frontend && npm test && npm run lint`
Expected: all tests pass, lint clean.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/signup.ts frontend/src/lib/signup.test.ts frontend/src/lib/authErrors.ts frontend/src/lib/authErrors.test.ts
git commit -m "Add VT email check and signup error messages (task 4.1)"
```

### Task 2: Signup page with passcode step, wired into App

**Files:**
- Create: `frontend/src/pages/SignupPage.tsx`
- Modify: `frontend/src/App.tsx` (signed-out branch), `frontend/src/pages/LoginPage.tsx` (add `onSignup` prop and link)

**Interfaces:**
- Consumes: `isVtEmail`, `signupErrorMessage` (Task 1); `supabase` from `lib/supabase.ts`.
- Produces: `SignupPage({ onBack }: { onBack: () => void })`; `LoginPage({ onSignup }: { onSignup: () => void })`.

- [ ] **Step 1: Implement `SignupPage`**

State: `step: 'account' | 'code'`, `email`, `password`, `code`, `error`, `notice`, `submitting`.
- Account step: empty fields → `'Enter your email and password.'`; `!isVtEmail(email)` → `'Use your vt.edu email address.'`; else `signUp({ email: email.trim(), password })`; on success go to code step with notice `` `We sent a 6-digit code to ${email.trim()}.` ``. Inputs `autoComplete="email"` / `"new-password"`. Link "Back to sign in" calls `onBack`.
- Code step: input `inputMode="numeric"`, `autoComplete="one-time-code"`, no `maxLength` (a pasted code may contain spaces); strip whitespace, require 6 digits else `'Enter the 6-digit code from your email.'`; `verifyOtp({ email: email.trim(), token, type: 'signup' })`; on error show `signupErrorMessage` and clear the code. On success call `onBack()` so a later sign-out shows the login page; the App listener shows the signed-in view. "Resend code" button → `resend({ type: 'signup', email: email.trim() })`, notice `'We sent a new code.'` or error. "Use a different email" → back to account step, keep email, clear password and code.
- All three action buttons `disabled={submitting}`.

- [ ] **Step 2: Wire App and LoginPage**

`App.tsx`: `const [showSignup, setShowSignup] = useState(false)`; signed out → `showSignup ? <SignupPage onBack={() => setShowSignup(false)} /> : <LoginPage onSignup={() => setShowSignup(true)} />`. `LoginPage`: below the submit button, a `type="button"` text button "Create an account" calling `onSignup`.

- [ ] **Step 3: Verify build**

Run: `cd frontend && npm run lint && npm test && npm run build`
Expected: lint clean, tests pass, build succeeds.

- [ ] **Step 4: Manual check against local Supabase**

Prereq: `./database/init_db.sh` (Docker), then in the generated `supabase/config.toml` set `[auth.email] enable_confirmations = true` and `[auth.email.template.confirmation] subject = "Your VIVA verification code"`, `content_path = "./supabase/templates/confirmation.html"` (a file containing `{{ .Token }}`), then `supabase stop && supabase start`. Point `frontend/.env.local` at the local URL and anon key; `npm run dev`.
Check, in order: `x@gmail.com` → VT error, no request; ` New.Student@VT.EDU ` + password → code step, email arrives in Mailpit (`http://127.0.0.1:54324`); wrong code → `'That code is incorrect or has expired.'`; Resend → second email; pasted `123 456`-style correct code → signed-in view showing role `no role`; `select role from public.users where email = 'new.student@vt.edu'` → `student`; "Use a different email" returns to step 1 with the email kept; buttons disabled during requests.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/SignupPage.tsx frontend/src/App.tsx frontend/src/pages/LoginPage.tsx
git commit -m "Add signup page with passcode verification (task 4.1)"
```

### Task 3: Process doc and memory bank

**Files:**
- Create: `docs/auth/signup-process.md`
- Modify: `memory-bank/active-context.md`, `memory-bank/progress.md`, `memory-bank/decisions-and-open-questions.md`

- [ ] **Step 1: Write `docs/auth/signup-process.md`**

Human-facing: the flow (steps 1–2, resend), where vt.edu and the student role are enforced (trigger + CHECK, not the client), the Supabase settings table from the spec (hosted status as of 2026-10-10, local `config.toml` lines from Task 2 Step 4), and the spec's open decisions and SMTP dependency, attributed to their sources.

- [ ] **Step 2: Factual review**

Check every claim against `database/viva_schema.sql`, `docs/Roles and Permissions.pdf` §6.1, and the code from Tasks 1–2. Report the check by name (documentation review, not TDD).

- [ ] **Step 3: Update memory bank**

Dated 2026-10-10 entries: task 4.1 status (branch, not pushed unless it is), verification actually run, open decisions and the SMTP dependency.

- [ ] **Step 4: Commit**

```bash
git add docs/auth/signup-process.md memory-bank/
git commit -m "Document task 4.1 signup process"
```
