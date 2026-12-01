# Task 18.7: design document as built

## Intent

`docs/VIVA_Design_doc.pdf` (Overleaf project "VIVA Design doc", added 2026-09-22) describes
the September plan. Sprint 5 task 18.7 updates it to match what is on `main`, for the final
project hand-in alongside the demo (assumed; not stated in the task).

## Goals

- Sections 2 (components) and 3 (resources) state what the code on `main` does today.
- One new Section 6, "Changes from the original design": planned, built, why, PR.
- The architecture figure shows the built system.

## Non-goals

- Redrawing the design sketches (Section 5) or the draw.io sequence diagrams.
- Documenting features that are only previews (chair section comparison) as shipped.

## Anti-goals

- Any claim the code does not back. Unverified facts are marked as such.
- Overwriting teammates' Overleaf edits.

## Approaches

1. **Download the source, edit locally, upload back (chosen).** A reviewable diff, no
   dependence on Overleaf's editor. Risk: concurrent Overleaf edits (handled below).
2. Edit in Overleaf through the browser. Slow and error-prone across 17 pages; edits a shared
   project live.
3. A change list someone applies by hand. Least risk, most work for a person.

## Design

- Source: `main.tex` from the Overleaf zip downloaded 2026-11-30 18:40, edited at
  `~/projects/VIVA-design-doc-src` (outside the repo).
- Sections 2–3 are rewritten from code. Each fact comes from a file on `main`.
- Endpoint roles: a role is named only after reading its check (FastAPI
  `require_account_role` or the `viva_*` SQL function). Otherwise endpoints are grouped by job
  without roles.
- Versions come from the package files as ranges (for example Python >=3.13, set by the
  Workers runtime). The PostgreSQL version is the targeted one, not a verified hosted value.
- Figure 1 (architecture) is replaced by a TikZ diagram of the built system. The old design is
  mentioned once in Section 6.
- Section 6 is the only list of changes. Notes under old figures appear only where a figure
  shows something that does not exist (for example `POST /Login` in the login flow).
- Section 5 sketches stay as the original design, without per-sketch notes.
- The Section 4.1 errors are fixed ("Flask", "Enter Caption", "Figure ??").
- The dashboard API (`GET /ExamStatistics`) is described as built only if PR #108 has merged
  when this lands; otherwise as pending.
- Authors are unchanged. The date becomes "December 2026 (updated)".

## Hand-off

- No local LaTeX install. Rahil compiles in Overleaf; compile errors come back for fixing.
- Before uploading, Rahil checks Overleaf History for edits after 2026-11-30 18:40. If there
  are any, the source is downloaded again and merged first.
- The compiled PDF replaces `docs/VIVA_Design_doc.pdf` in one PR, with this spec.

## Left to the builder

Wording, section lengths, and the TikZ layout.
