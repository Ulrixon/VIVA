# Administration: accounts, courses and course staff

Implements the account and course rows of `docs/Roles and Permissions.pdf` §4.1, with the processes in §6.3 (role change), §6.4 (TAs) and §6.6 (deactivation). Database: schema section 32 (`viva_admin_*`, `viva_course_*`), service-role only. Backend: `backend/src/controllers/administration.py`. Frontend: `/admin` (Users), `/admin/courses` (co-instructors), `/instructor/courses` (new courses, TAs).

Every route needs a bearer token. IDs are decimal strings (courses) or UUIDs (users). Errors use `{"detail": "...", "code": "..."}`; `code` is present only where listed. Database messages other than the fixed ones below are never passed on.

## Routes

| Route | Account role | Who, inside the database |
|---|---|---|
| `GET /Users` | admin | active admin |
| `PUT /UpdateUserRole` | admin | active admin, not on their own account |
| `PUT /DeactivateUser` | admin | active admin, not on their own account |
| `PUT /ReactivateUser` | admin | active admin, not on their own account |
| `POST /Courses` | instructor | active instructor; becomes the course instructor |
| `GET /Courses` | admin | active admin |
| `GET /CourseStaff?course_id=` | instructor or admin | course instructor, or admin |
| `PUT /UpdateCourseStaff` | instructor or admin | TAs: course instructor. Co-instructors: admin |

`PUT /ReactivateUser` and the two list reads (`GET /Users`, `GET /Courses`) are additions the roles document does not name. A user list is required by its user-management view; a course list is needed for an admin to find a course for co-instructors; reactivation undoes a mistaken deactivation without SQL.

## Accounts

`GET /Users` → `{"users": [Account], "truncated": false}`, at most 1,000, ordered by email. The page filters in the browser.

`Account`: `{"user_id", "email", "full_name" (or null), "role" ("student" | "instructor" | "admin"), "is_active", "created_at"}`.

`PUT /UpdateUserRole {"user_id", "role"}` → the updated `Account`. `role` must be `student`, `instructor` or `admin` (`ta` is a course role: 422). Steps (§6.3):

1. `viva_admin_user_check`: caller is an active admin, target exists and is not the caller.
2. Supabase Auth Admin API: `PUT /auth/v1/admin/users/{id}` with `{"app_metadata": {"role": ...}}`.
3. `viva_admin_user_role_set`: updates `users.role` and writes audit `user.role_changed` (`old_value`/`new_value`: `{"role"}`).
4. If step 3 fails, step 2 is undone. If the undo fails too: 503 `change_incomplete`; repeating the request repairs it.

An unchanged role changes nothing and writes no audit row. The backend reads the role from Supabase Auth on every request, so API access changes at once; the browser shows the new role after the user signs in again. Course enrollments are not changed.

`PUT /DeactivateUser {"user_id"}` bans the account in Supabase Auth (`ban_duration` 876000h), then sets `users.is_active = false` with audit `user.deactivated`. `PUT /ReactivateUser` lifts the ban (`none`) and sets it back with `user.reactivated`. Grades, submissions and audit rows are kept. A deactivated user's API calls return 401 at once (inactive account and banned token); token refresh fails, so their browser session ends within the token lifetime.

## Courses

`POST /Courses {"code", "title", "term", "section"?}` → 201 `Course` `{"course_id", "code", "title", "term", "section"}`. Fields are trimmed; code ≤ 40, title ≤ 255, term ≤ 40, section ≤ 20 (blank → `001`). The creator gets an `instructor` enrollment; audit `course.created`. 409 `course_exists` when code, term and section are taken.

`GET /Courses` → `{"courses": [Course + "instructors": [{"user_id", "email", "full_name"}]], "truncated"}`, at most 1,000.

## Course staff

`GET /CourseStaff?course_id=` → `CourseStaff`: `Course` + `"staff": [{"user_id", "email", "full_name", "course_role" ("instructor" | "ta"), "is_active"}]`, instructors first.

`PUT /UpdateCourseStaff {"course_id", "email", "course_role" ("ta" | "instructor"), "action" ("add" | "remove")}` → the updated `CourseStaff`.

- Add: the email must belong to an active account (else 404 `account_not_found`: ask them to sign up). A student of the course cannot become its staff (409 `enrolled_as_student`). Adding a TA who is already an instructor: 409 `already_instructor`. A co-instructor needs the instructor account role (409 `needs_instructor_account`). A TA may be upgraded to co-instructor. Re-adding the same role changes nothing. Audit `course.staff_added`.
- Remove: the person must hold that course role (404 `staff_not_found`). The last instructor cannot be removed (409 `last_instructor`). The enrollment is deleted; the person's `exam_graders` rows for exams without approved grades are deleted; their scores and `submission_graders` claims stay (an instructor takes those over). Audit `course.staff_removed` with `new_value.exam_graders_removed`.

## Errors

| Status | Code | When |
|---|---|---|
| 401 | | inactive or missing account |
| 403 | | account role or course role not allowed (`Insufficient role` from the guard) |
| 403 | `own_account` | an admin changing their own account |
| 404 | `user_not_found`, `course_not_found`, `account_not_found`, `staff_not_found` | as above |
| 409 | `course_exists`, `enrolled_as_student`, `already_instructor`, `needs_instructor_account`, `last_instructor` | as above |
| 422 | | invalid body or IDs |
| 503 | `change_incomplete` | Auth was changed but could not be restored after a failed save |
| 503 | | database or Auth unavailable, unexpected reply |

## Rollout

Apply schema section 32 (it can be applied on its own, and rerun), then deploy the backend, then the frontend. The Auth Admin API calls use the backend's existing `SUPABASE_SECRET_KEY`; no new secret.
