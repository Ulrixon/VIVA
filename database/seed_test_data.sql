-- =====================================================================
-- seed_test_data.sql: test roles, course and enrollments (SQL Editor)
--
-- The SQL Editor version of seed_dev_data.py, for a hosted project set up
-- through the Supabase dashboard. It sets each test account's role,
-- creates the test course, and enrolls the test accounts. Test data only:
-- never run it on a project with real students.
--
-- Before running:
--   1. Run database/viva_schema.sql.
--   2. Authentication > Users > Add user: create the six accounts below,
--      with "Auto Confirm User" checked. Do not insert into auth.users
--      with SQL.
--
-- Then paste this whole file into the SQL Editor and run it. It stops with
-- an error, changing nothing, if an account is missing or unconfirmed.
-- Safe to run again: roles, the course and enrollments are updated, never
-- duplicated.
--
-- The writes are one DO block, with no temporary tables, because the SQL
-- Editor may run separate statements on separate connections. The SELECT
-- at the end only reads.
--
--   Email                    Account role  Course role (CS 4520, Fall 2026, 001)
--   viva.admin@vt.edu        admin         none
--   viva.instructor@vt.edu   instructor    instructor
--   viva.ta@vt.edu           student       ta (TA is a course role only)
--   viva.student1@vt.edu     student       student
--   viva.student2@vt.edu     student       student
--   viva.outsider@vt.edu     student       none (checks course data stays hidden)
-- =====================================================================
DO $$
DECLARE
    v_users CONSTANT jsonb := '[
        {"email": "viva.admin@vt.edu",      "full_name": "VIVA Admin",      "account_role": "admin",      "course_role": null},
        {"email": "viva.instructor@vt.edu", "full_name": "Test Instructor", "account_role": "instructor", "course_role": "instructor"},
        {"email": "viva.ta@vt.edu",         "full_name": "Test TA",         "account_role": "student",    "course_role": "ta"},
        {"email": "viva.student1@vt.edu",   "full_name": "Test Student 1",  "account_role": "student",    "course_role": "student"},
        {"email": "viva.student2@vt.edu",   "full_name": "Test Student 2",  "account_role": "student",    "course_role": "student"},
        {"email": "viva.outsider@vt.edu",   "full_name": "Test Outsider",   "account_role": "student",    "course_role": null}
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
    -- public.users.role must match it. The signup trigger created every
    -- profile as 'student'.
    UPDATE auth.users AS a
    SET raw_app_meta_data = COALESCE(a.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', s.account_role),
        raw_user_meta_data = COALESCE(a.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', s.full_name)
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text)
    WHERE lower(a.email) = s.email;

    UPDATE public.users AS u
    SET role = s.account_role,
        full_name = s.full_name
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text), auth.users AS a
    WHERE lower(a.email) = s.email AND u.id = a.id;

    INSERT INTO public.courses (code, title, term, section, created_by)
    SELECT 'CS 4520', 'VIVA Test Course', 'Fall 2026', '001', a.id
    FROM auth.users AS a
    WHERE lower(a.email) = 'viva.instructor@vt.edu'
    ON CONFLICT (code, term, section) DO UPDATE SET title = EXCLUDED.title
    RETURNING id INTO v_course_id;

    INSERT INTO public.enrollments (course_id, user_id, course_role)
    SELECT v_course_id, a.id, s.course_role
    FROM jsonb_to_recordset(v_users) AS s(email text, full_name text, account_role text, course_role text)
    JOIN auth.users AS a ON lower(a.email) = s.email
    WHERE s.course_role IS NOT NULL
    ON CONFLICT (course_id, user_id) DO UPDATE SET course_role = EXCLUDED.course_role;

    RAISE NOTICE 'Seeded 6 accounts and course % (CS 4520, Fall 2026, section 001)', v_course_id;
END;
$$;

-- Check: one row per test account. Expect the account roles above, and
-- course roles for everyone except the admin and the outsider. Users must
-- log in again (or refresh their token) to get a changed role in their token.
SELECT u.email,
       u.role                          AS account_role,
       a.raw_app_meta_data ->> 'role'  AS token_role,
       en.course_role
FROM public.users AS u
JOIN auth.users AS a ON a.id = u.id
LEFT JOIN public.enrollments AS en
       ON en.user_id = u.id
      AND en.course_id = (SELECT id FROM public.courses
                          WHERE code = 'CS 4520' AND term = 'Fall 2026' AND section = '001')
WHERE u.email IN ('viva.admin@vt.edu', 'viva.instructor@vt.edu', 'viva.ta@vt.edu',
                  'viva.student1@vt.edu', 'viva.student2@vt.edu', 'viva.outsider@vt.edu')
ORDER BY u.email;
