# Admin features: accounts, courses, course staff (Anil Kommineni)

## 2026-11-22 — Implementation (branch `admin-functionality`, from main `6ff944b`, uncommitted)

Context (facts)
- `/admin` was a placeholder from task 4.6 (`<h1>Admin home</h1>`); no admin API routes existed. Courses, TA course enrollments and account roles were set by hand in SQL.
- Spec: `docs/Roles and Permissions.pdf` §4.1 (matrix), §5, §6.3, §6.4, §6.6, rejection cases 3–8, 13, 14.
- `core/auth.current_user` already reads the role and `banned_until` from Supabase Auth on every request.

What was built
- SQL section 32 (`database/viva_schema.sql`): `viva_admin_actor`, `viva_admin_user_json`, `viva_admin_users_list`, `viva_admin_user_target`, `viva_admin_user_check`, `viva_admin_user_role_set`, `viva_admin_user_active_set`, `viva_course_json`, `viva_course_create`, `viva_course_staff_json`, `viva_admin_courses_list`, `viva_course_staff_read`, `viva_course_staff_update`. Service-role only; audit rows `user.role_changed|deactivated|reactivated`, `course.created`, `course.staff_added|staff_removed`.
- Backend: `controllers|services|repositories|schemas/administration.py`; routes `GET /Users`, `PUT /UpdateUserRole`, `PUT /DeactivateUser`, `PUT /ReactivateUser`, `POST /Courses`, `GET /Courses`, `GET /CourseStaff`, `PUT /UpdateCourseStaff`. Role/ban changes go to the Supabase Auth Admin API (`PUT /auth/v1/admin/users/{id}`, `apikey` header only) with restore on a failed DB save.
- Frontend: `/admin` Users (search, role change, deactivate/reactivate, own row locked), `/admin/courses` (co-instructors), `/instructor/courses` (new course, TAs). `AdminNavigation`; instructor sidebar "Courses". `authenticatedApiClient` gains opt-in `postCoded`/`putCoded` that keep a 4xx body's `code` (default calls still never read error bodies).
- Docs: `docs/api/administration-contract.md`.
- Test-only change: `backend/tests/test_double_grading.py` message slice now ends at "-- 32.".

Decisions (assistant, at the user's "implement the admin features"; not team-confirmed)
- Added `PUT /ReactivateUser`, `GET /Users`, `GET /Courses` (not named in the matrix). Reason: user-management view needs a list; admins need a course list for co-instructors; undo without SQL.
- Lists return at most 1,000 rows and filter in the browser. Reason: the API client only allows `[A-Za-z0-9_-]` query values, so emails can't be sent as a search parameter.
- A student of a course cannot be added as its staff (409). Reason: they may hold submissions there. The PDF says "adds or updates".
- A co-instructor needs the instructor account role (409). Reason: instructor views require it.
- Removing staff deletes their `exam_graders` rows for unapproved exams; keeps scores and `submission_graders`. Reason: PDF "assigned submissions return to the instructor"; approved exams untouched.
- Deactivation bans for 876000h; no explicit sign-out call (no Admin API to revoke by user ID). API access ends at once (backend checks ban and `is_active`); refresh fails.
- Role change sets only `app_metadata.role` (GoTrue merges app_metadata).

Verification (2026-11-22, local)
| Check | Result |
|---|---|
| Database (PGlite) | 301 pass (19 new in `administration.integration.test.mjs`) |
| Backend | 1,755 pass (33 new in `test_administration.py`; route-guard matrix extended) |
| Frontend | 2,446 pass; oxlint, `tsc -b`, production build pass |

Not verified
- Real Supabase Auth Admin API call with the hosted `sb_secret_` key (only mocked). Browser walkthrough. Hosted.

Open
- Rollout: apply section 32, deploy backend, then frontend.
- `GET /AuditLog` (admin: role-change entries) not built.
- Instructor-side co-instructor requests and roster-upload conflicts with existing TA role are not handled.
