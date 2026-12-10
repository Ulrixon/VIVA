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

## Try the current navigation

Open the [instructor demo](https://viva-dev.pages.dev/demo/instructor). Choose **Student List Upload** to open `/instructor/students`, then **Exams** to return to the builder. On a narrow screen the sidebar uses compact labels. The top-right account menu contains **Sign out**.

The original [PR #40](https://github.com/Ulrixon/VIVA/pull/40) also tested sticky navigation, keyboard focus, role isolation and draft recovery. Run the synthetic Exam Builder from a local fixture build for an account-free review. [Frontend preview instructions](../../../frontend/README.md#component-previews)
