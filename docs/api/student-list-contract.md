# Roster API Contract: `GET /StudentList`, `POST /UploadStudentList`, `PUT /UpdateStudentList`

Status (2026-10-21): contract by Rahil Desai (task 7.1), reviewed by Anil Kommineni. Implemented in tasks 7.3 and 7.4 (PR #27): `backend/src/*/student_list.py` and the roster block of section 12 in `database/viva_schema.sql`. Still needed: the 7.5 form changes listed under [Differences from the 7.5 mock](#differences-from-the-75-mock).

Frontend integration update (2026-10-24): **Student List Upload** in the instructor sidebar (`/instructor/students`) consumes this GET/POST contract, including revision, nullable profile names and partial200/rejected-index mapping. The older mock differences below explain why adaptation was needed; the current [7.5 handoff](student-list-upload.md) and [navigation guide](../frontend/instructor-exam-setup.md) describe the mounted behavior. Hosted write/authorization acceptance remains separate.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.2 matrix, §5 and §6.5 roster process, §7 cases 15–18.
- `database/viva_schema.sql`: `exam_assignments`, `roster_invites`, `enrollments.course_role`, `trg_enroll_rostered_student`, `claim_roster_invites`, `handle_new_user`, and the roster functions `viva_roster_read`, `viva_roster_write` and `viva_verified_accounts`.
- Design: `docs/superpowers/specs/2026-10-18-sprint2-api-contracts-design.md`.
- Consumer mock: [student-list-upload.md](student-list-upload.md) (task 7.5, PR #22).

## Conventions

- JSON is snake_case. BIGINT IDs are decimal strings, user IDs are UUID strings, timestamps are ISO 8601 UTC or `null`. These match the implemented exam-settings API and both mocks. The camelCase upload contract is aligned in the 9.x sub-project.
- Paths have no prefix or version. Parameters for GET go in the query string.
- Authorization follows Roles §3 and stops at the first failure: 401 when not logged in or the account is inactive, 403 for every permission failure (including records the caller may not see), and 404 only when the record does not exist. Identity comes only from the verified token, never from the body.
- Error bodies are FastAPI's `{"detail": "<message>"}`. They add a `code` where the client must branch on it. FastAPI's own schema validation 422 has a list in `detail` and no `code`.
- Responses that contain roster or submission data are sent with `Cache-Control: no-store`.

## Roster object

All three endpoints return it:

```json
{
  "exam_id": "9007199254740993",
  "revision": "<opaque string>",
  "roster": [
    { "email": "synthetic.a@vt.edu", "full_name": "Synthetic A", "status": "active" },
    { "email": "synthetic.b@vt.edu", "full_name": null, "status": "invited" }
  ]
}
```

- `roster` lists current entries only, sorted by email:
  - `active`: an active `exam_assignments` row.
  - `invited`: a pending `roster_invites` row.
- Removed assignments, cancelled invites and claimed invites stay in the database but are not listed. A claimed invite already appears as its assignment.
- `full_name` comes from the student's profile (`users.full_name`). It is always `null` for an invite.
- `revision` changes whenever the roster's entries or statuses change. Clients compare it for equality only.

## Who may call

All three endpoints: a caller with course role `instructor` in the exam's course (`enrollments`). Everyone else gets 403. That includes the course's TA, students, admins without that enrollment, and instructors of other courses.

## `GET /StudentList?exam_id=`

Returns the roster object. The 7.5 form uses it to load the roster, and to reload it after an uncertain outcome. Approved as a new endpoint by Anil Kommineni on 2026-10-19; the Roles matrix (§4.2) gets a matching row: Student No, TA No, Instructor Own course, Admin No.

```http
GET /StudentList?exam_id=9007199254740993
Authorization: Bearer <instructor session token>
```

## `POST /UploadStudentList`

Adds students to an exam roster.

```json
{ "exam_id": "9007199254740993", "students": [ { "email": "synthetic.a@vt.edu" } ] }
```

**Request rules:**
- `students` holds 1 to 1000 entries.
- Emails are trimmed and lowercased before they are checked.
- Entries may also carry `full_name` and `sis_user_id`. These are accepted and ignored; no columns store them.
- **Partial save.** Valid entries are saved. Invalid entries are skipped and listed in `rejected` with their index and row code. The response is `200` even when every entry is rejected; then nothing is saved.
- **Duplicates.** The first occurrence of an email is processed; each later occurrence is rejected as `duplicate_email`.

**Which accounts count:**
- Accounts are matched on `lower(users.email)`.
- An email counts as an account only once that account has verified its email (`auth.users.email_confirmed_at` is set). The `users` row is created at signup, before verification (`handle_new_user`), so an unverified account is treated as having no account. This preserves Roles §6.5 step 4 and §7 case 16.
- A deactivated, verified account is treated like any other account. It is added, but its requests still get 401.

**What happens to each valid email:**

| Current state | Result | Counted as |
| --- | --- | --- |
| Verified account, no assignment | New `active` assignment. The schema trigger enrolls the student in the course | `added` |
| Verified account, `removed` assignment | Set back to `active`. The student's earlier submissions were never deleted, so their active submission shows again (for example in `GET /Exams`) | `added` |
| Verified account, already `active` | Unchanged | `skipped` |
| No verified account, no pending invite | New pending invite, also when an earlier invite was cancelled. The email is never rejected because the student has not signed up or verified (Roles §6.5, §7 case 15) | `invited` |
| No verified account, pending invite | Unchanged | `skipped` |

**Repairing a missed invite.** An invite can be missed when an upload and the student's verification happen at the same moment. If a verified account still has a pending invite for this exam, that invite is claimed in the same write. To trigger the repair, upload that email again; repeating an upload is safe. `GET /StudentList` only reads and repairs nothing.

**Success.** A `200` returns the roster object plus `{ "added": n, "invited": n, "skipped": n, "rejected": [{ "index": n, "code": "<row code>" }] }`. The counts cover valid entries only, and `rejected` is `[]` when every entry is valid. Retrying is safe: a repeated upload skips the saved entries, rejects the same invalid ones and changes nothing.

### Worked example

In this request:
- Entry 0 normalizes to `synthetic.a@vt.edu`, a verified account with no assignment.
- Entry 1 is the same email, so it is `duplicate_email`.
- Entry 2 is not an email.
- Entry 3 belongs to an account that signed up but has not verified.

`synthetic.existing@vt.edu` was already on the roster.

```json
{
  "exam_id": "9007199254740993",
  "students": [
    { "email": " SYNTHETIC.A@VT.EDU " },
    { "email": "synthetic.a@vt.edu" },
    { "email": "not-an-email" },
    { "email": "synthetic.unverified@vt.edu" }
  ]
}
```

Response `200`. Entries 0 and 3 are saved; entries 1 and 2 are rejected:

```json
{
  "exam_id": "9007199254740993",
  "revision": "<opaque string>",
  "roster": [
    { "email": "synthetic.a@vt.edu", "full_name": "Synthetic A", "status": "active" },
    { "email": "synthetic.existing@vt.edu", "full_name": "Synthetic Existing", "status": "active" },
    { "email": "synthetic.unverified@vt.edu", "full_name": null, "status": "invited" }
  ],
  "added": 1,
  "invited": 1,
  "skipped": 0,
  "rejected": [
    { "index": 1, "code": "duplicate_email" },
    { "index": 2, "code": "invalid_email" }
  ]
}
```

If the instructor fixes entry 2 and uploads all four entries again, entries 0 and 3 are skipped (already active, already invited), entry 1 is still rejected as a duplicate, and the corrected entry 2 is saved.

## `PUT /UpdateStudentList`

Adds or removes roster students.

```json
{
  "exam_id": "9007199254740993",
  "expected_revision": "<revision from the last roster object>",
  "add": [ { "email": "synthetic.c@vt.edu" } ],
  "remove": [ "synthetic.a@vt.edu" ]
}
```

- `add` and `remove` together hold 1 to 1000 entries. `add` entries follow the POST rules for accounts and invites.
- **All-or-nothing.** A PUT is one edit tied to a revision. If any entry is invalid, nothing is saved, and the response is `422 invalid_rows` listing every invalid entry.
- `remove`:
  - An active assignment becomes `removed`.
  - A pending invite becomes `cancelled`.
  - An email that is not on the roster is `skipped`.
  - Submissions and grades are never touched.
- If `expected_revision` does not match the current roster, nothing changes, and the client reloads with `GET /StudentList`:

```json
{ "detail": "Roster changed; reload before saving your changes", "code": "roster_changed" }
```

- A `200` returns the roster object plus `{ "added": n, "invited": n, "removed": n, "skipped": n }`.

## Errors

| Status | `code` | When |
| --- | --- | --- |
| 401 | none | Not logged in, or account inactive |
| 403 | none | Not the instructor of the exam's course |
| 404 | `exam_not_found` | No exam with this `exam_id` |
| 409 | `roster_changed` | PUT only: stale `expected_revision` |
| 422 | none | Malformed body (FastAPI schema check; see below) |
| 422 | `invalid_rows` | PUT only: some entries are invalid. Body includes `errors: [{ "index": 0, "code": "invalid_email" }]` |
| 503 | none | Database unavailable |

Row codes, used in `rejected` (POST) and `errors` (PUT):
- `invalid_email`: not a valid `vt.edu` address, or longer than 255 characters.
- `duplicate_email`: the same email appears earlier in the same list.
- `ineligible_student`: the account holds course role `ta` or `instructor` in this course.
- `conflicting_entry`: PUT only. The same email appears in both `add` and `remove`; both entries are reported.

`index` is the zero-based position in `students`. For PUT, `add` entries come first, then `remove` entries.

- **Malformed body:** an empty `students` list, empty `add` and `remove` together, more than 1000 entries, or a missing field fails FastAPI's schema check. The response is `422` with a list in `detail` and no `code`, and nothing is saved.
- **403 vs. 404:** an instructor who asks about an existing exam in a course they do not teach gets 403. A nonexistent `exam_id` gets 404, whoever asks.
- **Unknown outcome:** a `503` on `POST` or `PUT` means the outcome is unknown. The client reloads with `GET /StudentList` before retrying.

## Differences from the 7.5 mock

Compared with [student-list-upload.md](student-list-upload.md), the 7.5 form and adapter (`frontend/src/lib/studentListApi.ts`) must change:
- Row errors use `index` (position in the JSON array) instead of `row_number`. The form maps `index` back to its CSV line.
- `full_name` and `sis_user_id` are accepted but ignored.
- `full_name` is always present in roster entries. It is `null` for invites and for profiles with no name, whereas the mock leaves it out. The adapter currently requires a non-empty string when the field is present, so it must accept `full_name: null`.
- `revision` and `GET /StudentList` are new. The adapter rejects unknown top-level keys, so it must accept `revision`.
- The mock blocks the whole import when any row is invalid. `POST` instead saves the valid rows and returns `200` with `rejected`, so the adapter must accept `rejected` and the form must show those rows after the save.
- The `422 invalid_rows` body (PUT only) carries `detail` and `code` at the top level, next to `errors`.
- Success is `200` only, never `201`.

## Negative authorization cases

Each case expects the stated status, and no change for writes. Run each write case on both a first request and a repeated one, so a request that only skips entries cannot get past the check.

| Endpoint | Caller | Expected |
| --- | --- | --- |
| All three | No token, expired token, inactive account | 401 |
| All three | Student; TA of the course; instructor of another course; admin not enrolled | 403 |
| All three | Instructor, unknown `exam_id` | 404 |
| `POST /UploadStudentList` | Instructor uploads the email of an account that signed up but has not verified | `200`; the email is `invited`, not `active` |

## Verified-account lookup

The roster functions read verification through `public.viva_verified_accounts(p_emails text[])` in the roster block of section 12 (approved by Anil Kommineni on 2026-10-19). Supabase gives `service_role` only `USAGE` on schema `auth`, so a `SECURITY INVOKER` function called as `service_role` cannot read `auth.users` (checked on 2026-10-18 in a local `supabase/postgres:17.11.0.004` container). The lookup therefore:
- is `SECURITY DEFINER`, owned by `postgres`, with an empty `search_path`;
- returns only `email` and `user_id` for accounts whose email is verified; callers pass lowercase emails;
- revokes `EXECUTE` from `PUBLIC`, `anon` and `authenticated` and grants it to `service_role` only, as `claim_roster_invites` does. Supabase's default privileges would otherwise let any logged-in user test whether an email is verified.

Verified on local Supabase (Postgres 17.11) on 2026-10-19: `anon` and logged-in users get `permission denied`, and `service_role` still cannot read `auth.users` directly. The hosted project's grants were not read; the roster tests must exercise the lookup against hosted dev before release.

## Decisions

All decided on 2026-10-19:
- `GET /StudentList` is approved as a new endpoint (Anil Kommineni).
- `POST /UploadStudentList` saves the valid entries and returns `200` with the rest in `rejected`, also when every entry is rejected (Anil Kommineni, following Roles §6.5). `PUT /UpdateStudentList` stays all-or-nothing, because a PUT is one edit tied to a revision (VIVA team). Replaces the interim all-or-nothing upload.
- An upload or `PUT add` re-adds students the instructor removed and re-invites emails whose invites were cancelled, counted in `added` or `invited`. There is no separate restore step (Anil Kommineni).
- `full_name` and `sis_user_id` are accepted and ignored for now; student profiles are never changed by a roster upload (Anil Kommineni). Revisit before the Canvas grade export: Canvas matches imported grades on SIS User ID or SIS Login ID, not email, so that feature may need a stored ID. Confirm the columns with a real Canvas gradebook export first.
- `viva_verified_accounts` is approved as a `SECURITY DEFINER` lookup, `service_role` only (Anil Kommineni).

## Open decisions

- Limits. Options: keep or change the defaults. Interim: at most 1000 roster entries per request (matches 7.5) and 15-minute view links, both configurable.

## Dependencies

- The 7.5 form and adapter changes listed under [Differences from the 7.5 mock](#differences-from-the-75-mock). Cheng-Shun Chuang owns them.
