# Instructor sidebar and account menu comparison

Captured on October 27, 2026. The original uses unchanged `main` commit `ced14ab20855b49e68f4e505281a281153edf6ff`; the updated screenshots use `fix/persistent-instructor-sidebar`. Each pair uses the same synthetic login, course, 80-exam fixture, viewport and scroll position. All Auth/API responses were intercepted locally. No real credentials, students or hosted writes appear here.

## Desktop — 1280 × 1000

| Original | Updated |
| --- | --- |
| ![Original desktop: account and sign-out card above the exam list](before-desktop.png) | ![Updated desktop: persistent left sidebar and account identity in the top-right header](after-desktop.png) |

## Mobile — 375 × 1000

| Original | Updated |
| --- | --- |
| ![Original mobile: navigation in the header and sign-out card in page content](before-mobile.png) | ![Updated mobile: compact left sidebar stays visible, with account identity at the top right](after-mobile.png) |

## Account dropdown

Sign out is available only after opening the account dropdown. Escape closes it and returns keyboard focus to the account control; clicking outside also closes it.

| Desktop | Mobile |
| --- | --- |
| ![Desktop account dropdown with Sign out](after-desktop-account-open.png) | ![Mobile account dropdown with Sign out](after-mobile-account-open.png) |

## Review navigation

[PR #40](https://github.com/Ulrixon/VIVA/pull/40) publishes [the signed-in instructor page](https://pr-40.viva-dev.pages.dev/instructor), [Student List Upload](https://pr-40.viva-dev.pages.dev/instructor/students), and [the no-login Builder demo](https://pr-40.viva-dev.pages.dev/previews/exam-builder/) after its Pages check succeeds.

1. Open the PR Pages preview at `/instructor` and sign in with an instructor account. Use an account provided by the team; no password is stored in this guide.
2. Choose **Student List Upload** in the left sidebar. Below 768px its visible label is **Students**, with the full accessible name **Student List Upload**. It opens `/instructor/students`.
3. Scroll a long exam list: the sidebar stays in view. Switch back to **Exams** to continue the existing Builder flow.
4. Open the top-right account control to see **Sign out**. Close with Escape or an outside click, then reopen and sign out to return to login.

The PR's `/previews/exam-builder/` entry demonstrates the same sidebar with in-memory exam/settings/roster data and needs no login. It does not show a signed-in account or contact real services. Production receives the fix only after review and merge to `main`.

Automated browser checks also cover 768, 767 and 320px, sticky navigation after scrolling 2000px, normal login form submission with synthetic Auth, retained drafts, pending-write navigation guards, reload and student/admin role isolation. Screenshots illustrate the UI; they are not proof of hosted exam or roster persistence.
