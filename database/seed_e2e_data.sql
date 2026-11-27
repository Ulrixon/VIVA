-- =====================================================================
-- seed_e2e_data.sql: accounts and course for the end-to-end test (SQL Editor)
--
-- Sets up the two synthetic accounts and the dedicated course that
-- e2e/tests/full-flow.spec.ts (task 18.1) uses. Every E2E run adds an exam
-- to this course, and approved exams can't be deleted, so keep it separate
-- from the shared test course (CS 4520). Test data only.
--
-- Before running:
--   1. Run database/viva_schema.sql.
--   2. Create the two accounts below, already confirmed: run
--      database/create_e2e_users.sh, or use Authentication > Users > Add
--      user with "Auto Confirm User" checked. Do not insert into auth.users
--      with SQL. Put their passwords in e2e/.env and the GitHub secrets,
--      never in this file.
--
-- Then paste this whole file into the SQL Editor and run it. It stops with
-- an error, changing nothing, if an account is missing or unconfirmed.
-- Safe to run again: roles, the course and enrollments are updated, never
-- duplicated.
--
--   Email                        Account role  Course role (E2E 100, Fall 2026, 001)
--   viva.e2e.instructor@vt.edu   instructor    instructor
--   viva.e2e.student@vt.edu      student       student
--
-- The course label shown in the app starts with "E2E 100", which matches
-- E2E_COURSE in e2e/.env.example.
-- =====================================================================
DO $$
DECLARE
    v_users CONSTANT jsonb := '[
        {"email": "viva.e2e.instructor@vt.edu", "full_name": "E2E Instructor", "account_role": "instructor", "course_role": "instructor"},
        {"email": "viva.e2e.student@vt.edu",    "full_name": "E2E Student",    "account_role": "student",    "course_role": "student"}
    ]';
    v_problems text;
    v_course_id bigint;
BEGIN

    SELECT string_agg(
               s.email || CASE WHEN a.id IS NULL THEN ' (missing)' ELSE ' (not confirmed)' END,
               ', ' ORDER BY s.email)
    INTO v_problems
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text)
    LEFT JOIN auth.users AS a ON lower(a.email) = s.email
    WHERE a.id IS NULL OR a.email_confirmed_at IS NULL;
    IF v_problems IS NOT NULL THEN
        RAISE EXCEPTION 'Create these accounts first, with Auto Confirm User checked: %', v_problems;
    END IF;

    -- The role claim in the login token comes from app_metadata, and
    -- public.users.role must match it. The signup trigger created both
    -- profiles as 'student'.
    UPDATE auth.users AS a
    SET raw_app_meta_data = COALESCE(a.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', s.account_role),
        raw_user_meta_data = COALESCE(a.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', s.full_name)
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text)
    WHERE lower(a.email) = s.email;

    UPDATE public.users AS u
    SET role = s.account_role,
        full_name = s.full_name,
        is_active = TRUE
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text), auth.users AS a
    WHERE lower(a.email) = s.email AND u.id = a.id;

    INSERT INTO public.courses (code, title, term, section, created_by)
    SELECT 'E2E 100', 'VIVA End-to-End Test', 'Fall 2026', '001', a.id
    FROM auth.users AS a
    WHERE lower(a.email) = 'viva.e2e.instructor@vt.edu'
    ON CONFLICT (code, term, section) DO UPDATE SET title = EXCLUDED.title
    RETURNING id INTO v_course_id;

    -- The student must not hold a TA or instructor role here, or the roster
    -- upload rejects them as ineligible_student.
    INSERT INTO public.enrollments (course_id, user_id, course_role)
    SELECT v_course_id, a.id, s.course_role
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text)
    JOIN auth.users AS a ON lower(a.email) = s.email
    ON CONFLICT (course_id, user_id) DO UPDATE SET course_role = EXCLUDED.course_role;

    RAISE NOTICE 'Seeded 2 E2E accounts and course % (E2E 100, Fall 2026, section 001)', v_course_id;
END;
$$;

-- Check: one row per E2E account, with matching account_role and
-- token_role. Sign in again to pick up a changed role in the token.
SELECT u.email,
       u.role                          AS account_role,
       a.raw_app_meta_data ->> 'role'  AS token_role,
       en.course_role,
       c.id                            AS course_id
FROM public.users AS u
JOIN auth.users AS a ON a.id = u.id
LEFT JOIN public.courses AS c
       ON c.code = 'E2E 100' AND c.term = 'Fall 2026' AND c.section = '001'
LEFT JOIN public.enrollments AS en
       ON en.user_id = u.id AND en.course_id = c.id
WHERE u.email IN ('viva.e2e.instructor@vt.edu', 'viva.e2e.student@vt.edu')
ORDER BY u.email;
