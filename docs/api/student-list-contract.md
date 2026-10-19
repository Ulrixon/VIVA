# Roster API Contract: `GET /StudentList`, `POST /UploadStudentList`, `PUT /UpdateStudentList`

Status (2026-10-18): proposed by Rahil Desai for task 7.1. Needs review from Anil Kommineni (schema, Roles document) and Cheng-Shun Chuang (task 7.5 form). Not implemented; tasks 7.3 and 7.4 implement it.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.2 matrix, §5 and §6.5 roster process, §7 cases 15–18.
- `database/viva_schema.sql`: `exam_assignments`, `roster_invites`, `enrollments.course_role`, `trg_enroll_rostered_student`, `claim_roster_invites`, `handle_new_user`.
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

## `GET /StudentList?exam_id=` (proposed)

This endpoint is not in the Roles matrix. It is marked proposed until Anil approves it. It returns the roster object. The 7.5 form uses it to load the roster, and to reload it after an uncertain outcome.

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
- Entries may also carry `full_name` and `sis_user_id`. These are accepted and ignored (see open decisions).
- **Valid entries are saved.** Invalid entries are skipped and listed in `rejected`; the response is still `200`, even when every entry is rejected. When an email appears twice, the later entry is rejected as `duplicate_email`; the first is saved if it is otherwise valid.

**Which accounts count:**
- Accounts are matched on `lower(users.email)`.
- An email counts as an account only once that account has verified its email (`auth.users.email_confirmed_at` is set). The `users` row is created at signup, before verification (`handle_new_user`), so an unverified account is treated as having no account. This preserves Roles §6.5 step 4 and §7 case 16.
- A deactivated, verified account is treated like any other account. It is added, but its requests still get 401.

**What happens to each valid email:**

| Current state | Result | Counted as |
| --- | --- | --- |
| Verified account, no assignment | New `active` assignment. The schema trigger enrolls the student in the course | `added` |
| Verified account, `removed` assignment | Set back to `active` (interim, see open decisions) | `added` |
| Verified account, already `active` | Unchanged | `skipped` |
| No verified account, no pending invite | New pending invite. A cancelled invite is followed by a new one (interim, see open decisions). The email is never rejected because the student has not signed up or verified (Roles §6.5, §7 case 15) | `invited` |
| No verified account, pending invite | Unchanged | `skipped` |

**Repairing a missed invite.** An invite can be missed when an upload and the student's verification happen at the same moment. If a verified account still has a pending invite for this exam, that invite is claimed in the same write. To trigger the repair, upload that email again; repeating an upload is safe. `GET /StudentList` only reads and repairs nothing.

**Success.** A `200` returns the roster object plus `{ "added": n, "invited": n, "skipped": n, "rejected": [{ "index": n, "code": "<row code>" }] }`. The counts cover saved entries only, and `rejected` is `[]` when every entry is valid. Retrying is safe: a repeated upload skips the saved entries, rejects the same invalid ones and changes nothing.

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

Response `200`. Entries 0 and 3 are saved:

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

- `add` and `remove` together hold 1 to 1000 entries. `add` entries follow the POST rules, except that PUT is all-or-nothing: if any entry is invalid, nothing is saved, and the response is `422 invalid_rows` listing every invalid entry.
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
| 422 | `invalid_rows` | PUT only. Body includes `errors: [{ "index": 0, "code": "invalid_email" }]` |
| 503 | none | Database unavailable |

Row codes:
- `invalid_email`: not a valid `vt.edu` address, or longer than 255 characters.
- `duplicate_email`: the same email appears twice in the request.
- `ineligible_student`: the account holds course role `ta` or `instructor` in this course.
- `conflicting_entry`: PUT only. The same email appears in both `add` and `remove`.

`index` is the zero-based position in `students`. For PUT, `add` entries come first, then `remove` entries.

- **Malformed body:** an empty `students` list, empty `add` and `remove` together, more than 1000 entries, or a missing field fails FastAPI's schema check. The response is `422` with a list in `detail` and no `code`. On PUT, only problems with individual entries return `422 invalid_rows`; on POST they are listed in `rejected`.
- **403 vs. 404:** an instructor who asks about an existing exam in a course they do not teach gets 403. A nonexistent `exam_id` gets 404, whoever asks.
- **Unknown outcome:** a `503` on `POST` or `PUT` means the outcome is unknown. The client reloads with `GET /StudentList` before retrying.

## Differences from the 7.5 mock

Compared with [student-list-upload.md](student-list-upload.md):
- Row errors use `index` (position in the JSON array) instead of `row_number`. The form maps `index` back to its CSV line.
- `full_name` and `sis_user_id` are accepted but ignored.
- `full_name` is always present in roster entries. It is `null` for invites and for profiles with no name, whereas the mock leaves it out. The 7.5 adapter (`frontend/src/lib/studentListApi.ts`) currently requires a non-empty string when the field is present, so it must accept `full_name: null`.
- `revision` and `GET /StudentList` are new. The 7.5 adapter rejects unknown top-level keys, so it must also accept `revision` in the response.
- The mock blocks the whole import when any row is invalid. `POST` instead saves the valid rows and returns `200` with `rejected`, so the 7.5 adapter must accept `rejected` and show those rows.
- The `422 invalid_rows` body (PUT only) also carries `detail` and `code` at the top level, next to `errors`.
- Success is `200` only, never `201`.

## Negative authorization cases

Each case expects the stated status, and no change for writes. Run each write case on both a first request and a repeated one, so a request that only skips entries cannot get past the check.

| Endpoint | Caller | Expected |
| --- | --- | --- |
| All three | No token, expired token, inactive account | 401 |
| All three | Student; TA of the course; instructor of another course; admin not enrolled | 403 |
| All three | Instructor, unknown `exam_id` | 404 |
| `POST /UploadStudentList` | Instructor uploads the email of an account that signed up but has not verified | `200`; the email is `invited`, not `active` |

## Decisions

- Decision (2026-10-19, VIVA team): `POST /UploadStudentList` saves the valid entries and returns `200` with the rest in `rejected`, also when every entry is rejected (the literal reading of Roles §6.5). `PUT /UpdateStudentList` stays all-or-nothing, because a PUT is one edit tied to a revision. Replaces the interim all-or-nothing upload.

## Open decisions

- Open decision: does an upload (or `PUT add`) re-add students the instructor removed, and re-invite emails whose invites were cancelled? Options: re-add, or skip them and require a separate explicit restore. Interim: re-add, counted in `added` or `invited`.
- Open decision: should `full_name` and `sis_user_id` from an uploaded roster be stored? Options: ignore them, or have Anil add invite or profile columns. Interim: accepted and ignored; student profiles are never changed by a roster upload.
- Open decision: limits. Options: keep or change the defaults. Interim: at most 1000 roster entries per request (matches 7.5) and 15-minute view links, both configurable.

## Dependencies

- Dependency: approval of `GET /StudentList`. Anil Kommineni must provide it.
- Dependency: the 7.5 adapter (`frontend/src/lib/studentListApi.ts`) must accept `200` with `rejected` from `POST`. Cheng-Shun Chuang must provide it.
- Dependency: the roster functions need a `SECURITY DEFINER` helper to read `auth.users.email_confirmed_at`. It goes in Anil's schema file, so he must approve it. Checked on 2026-10-18 in a local `supabase/postgres:17.11.0.004` container:
  - Supabase's own init scripts give `service_role` only `USAGE` on schema `auth`.
  - A `SECURITY INVOKER` function called as `service_role` failed with `permission denied for table users`.
  - A `SECURITY DEFINER` function owned by `postgres` succeeded.
  - Supabase's default privileges also let `authenticated` execute a new public function. The helper must therefore `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` and grant execute to `service_role` only, as `claim_roster_invites` does. Otherwise any logged-in user could test whether an email is verified.
  - The hosted project's grants were not read (no Management API token on this machine). The roster functions' 7.3 tests must exercise the helper against hosted dev before release.
