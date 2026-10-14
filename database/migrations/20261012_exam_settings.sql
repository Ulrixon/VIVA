-- Task 6.7: server-only exam settings and permission-filtered exam reads.
--
-- Apply after database/viva_schema.sql, through a reviewed migration. This
-- file defines functions only; it neither adds columns nor broadens browser
-- RLS. The trusted backend must derive p_actor_id from verified Supabase Auth,
-- never from a request body. Browser roles cannot execute any of these RPCs.
--
-- Settings + exam_graders are saved by one PostgreSQL statement/transaction.
-- Keep these reads VOLATILE (the default), so the save function's final read
-- sees its own changes rather than a STABLE function's earlier snapshot.
BEGIN;

CREATE OR REPLACE FUNCTION public.viva_exam_settings_read(
    p_exam_id bigint,
    p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_exam public.exams%ROWTYPE;
    v_active boolean;
    v_graders jsonb;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_exam_id IS NULL OR p_exam_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive exam ID is required';
    END IF;
    SELECT e.* INTO v_exam
    FROM public.exams AS e
    WHERE e.id = p_exam_id
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    PERFORM 1
    FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id
      AND en.user_id = p_actor_id
      AND en.course_role = 'instructor';
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Instructor access to this course is required';
    END IF;

    SELECT COALESCE(jsonb_agg(g.grader_id::text ORDER BY g.grader_id), '[]'::jsonb)
    INTO v_graders
    FROM public.exam_graders AS g
    WHERE g.exam_id = p_exam_id;
    RETURN jsonb_build_object(
        'exam_id', v_exam.id::text,
        'course_id', v_exam.course_id::text,
        'due_at', to_char(v_exam.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'is_published', v_exam.is_published,
        'grader_ids', v_graders,
        'updated_at', to_char(v_exam.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_exam_settings_save(
    p_exam_id bigint,
    p_actor_id uuid,
    p_due_at timestamptz,
    p_is_published boolean,
    p_grader_ids uuid[],
    p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_exam public.exams%ROWTYPE;
    v_active boolean;
    v_eligible_count bigint;
    v_updated_at timestamptz;
BEGIN
    -- Share locks prevent profile deactivation and enrollment changes from
    -- racing the privileged write. The exam row serializes settings saves.
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id
    FOR SHARE;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_exam_id IS NULL OR p_exam_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive exam ID is required';
    END IF;
    SELECT e.* INTO v_exam
    FROM public.exams AS e
    WHERE e.id = p_exam_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    PERFORM 1
    FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id
      AND en.user_id = p_actor_id
      AND en.course_role = 'instructor'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Instructor access to this course is required';
    END IF;
    IF p_is_published IS NULL
       OR p_grader_ids IS NULL
       OR p_expected_updated_at IS NULL
       OR NOT isfinite(p_expected_updated_at)
       OR (p_due_at IS NOT NULL AND NOT isfinite(p_due_at)) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Valid settings and a revision are required';
    END IF;
    IF v_exam.updated_at IS DISTINCT FROM p_expected_updated_at THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Exam settings changed; reload before saving';
    END IF;
    IF cardinality(p_grader_ids) > 100 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'At most 100 graders may be selected';
    END IF;
    IF COALESCE(array_ndims(p_grader_ids), 1) <> 1
       OR array_position(p_grader_ids, NULL::uuid) IS NOT NULL
       OR cardinality(p_grader_ids) <> (
           SELECT count(DISTINCT selected.grader_id)
           FROM unnest(p_grader_ids) AS selected(grader_id)
       ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Grader IDs must be a unique list of users';
    END IF;

    -- Lock all existing candidate profiles/enrollments in a consistent order,
    -- including ineligible rows, before deciding whether the complete list is
    -- valid. Missing, inactive, cross-course, and student graders reject all
    -- changes; account-level instructor/admin is not a course permission.
    PERFORM u.id
    FROM public.users AS u
    WHERE u.id = ANY(p_grader_ids)
    ORDER BY u.id
    FOR SHARE;
    PERFORM en.id
    FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id AND en.user_id = ANY(p_grader_ids)
    ORDER BY en.user_id
    FOR SHARE;
    SELECT count(*) INTO v_eligible_count
    FROM public.users AS u
    JOIN public.enrollments AS en ON en.user_id = u.id
    WHERE u.id = ANY(p_grader_ids)
      AND u.is_active
      AND en.course_id = v_exam.course_id
      AND en.course_role IN ('ta', 'instructor');
    IF v_eligible_count <> cardinality(p_grader_ids) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Graders must be active staff in this course';
    END IF;

    v_updated_at := GREATEST(clock_timestamp(), v_exam.updated_at + interval '1 microsecond');
    UPDATE public.exams
    SET due_at = p_due_at,
        is_published = p_is_published,
        updated_at = v_updated_at
    WHERE id = p_exam_id;
    DELETE FROM public.exam_graders WHERE exam_id = p_exam_id;
    INSERT INTO public.exam_graders (exam_id, grader_id)
    SELECT p_exam_id, selected.grader_id
    FROM unnest(p_grader_ids) AS selected(grader_id)
    ORDER BY selected.grader_id;

    RETURN public.viva_exam_settings_read(p_exam_id, p_actor_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_exam_graders_list(
    p_exam_id bigint,
    p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_settings jsonb;
    v_graders jsonb;
BEGIN
    -- Reuse instructor authorization; never expose a global user directory.
    v_settings := public.viva_exam_settings_read(p_exam_id, p_actor_id);
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', u.id::text,
            'label', COALESCE(NULLIF(btrim(u.full_name), ''), u.email),
            'course_role', en.course_role
        ) ORDER BY lower(COALESCE(NULLIF(btrim(u.full_name), ''), u.email)) COLLATE "C", u.id
    ), '[]'::jsonb)
    INTO v_graders
    FROM public.users AS u
    JOIN public.enrollments AS en ON en.user_id = u.id
    WHERE en.course_id = (v_settings ->> 'course_id')::bigint
      AND en.course_role IN ('ta', 'instructor')
      AND u.is_active;
    RETURN v_graders;
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_exam_read_visible(
    p_exam_id bigint,
    p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_exam public.exams%ROWTYPE;
    v_active boolean;
    v_course_role text;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_exam_id IS NULL OR p_exam_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive exam ID is required';
    END IF;
    SELECT e.* INTO v_exam
    FROM public.exams AS e
    WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    SELECT en.course_role INTO v_course_role
    FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id AND en.user_id = p_actor_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Exam access is not permitted';
    END IF;
    IF v_course_role = 'instructor' THEN
        NULL; -- Every co-instructor may read their own course's exams.
    ELSIF v_course_role = 'ta' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.exam_graders AS g
            WHERE g.exam_id = p_exam_id AND g.grader_id = p_actor_id
        ) THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Exam access is not permitted';
        END IF;
    ELSIF v_course_role = 'student' THEN
        IF NOT v_exam.is_published OR NOT EXISTS (
            SELECT 1 FROM public.exam_assignments AS a
            WHERE a.exam_id = p_exam_id
              AND a.student_id = p_actor_id
              AND a.status = 'active'
        ) THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Exam access is not permitted';
        END IF;
    ELSE
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Exam access is not permitted';
    END IF;
    RETURN jsonb_build_object(
        'exam_id', v_exam.id::text,
        'course_id', v_exam.course_id::text,
        'title', v_exam.title,
        'instructions', v_exam.instructions,
        'due_at', to_char(v_exam.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'is_published', v_exam.is_published
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_exam_list_visible(
    p_actor_id uuid,
    p_course_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_course_role text;
    v_exams jsonb;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_course_id IS NULL OR p_course_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive course ID is required';
    END IF;
    PERFORM 1 FROM public.courses AS c WHERE c.id = p_course_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Course not found';
    END IF;
    SELECT en.course_role INTO v_course_role
    FROM public.enrollments AS en
    WHERE en.course_id = p_course_id AND en.user_id = p_actor_id;
    IF NOT FOUND OR v_course_role NOT IN ('instructor', 'ta', 'student') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Course access is not permitted';
    END IF;

    -- Filter in SQL, not after returning hidden exam metadata to the client.
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'exam_id', e.id::text,
        'course_id', e.course_id::text,
        'title', e.title,
        'instructions', e.instructions,
        'due_at', to_char(e.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'is_published', e.is_published
    ) ORDER BY e.id), '[]'::jsonb)
    INTO v_exams
    FROM public.exams AS e
    WHERE e.course_id = p_course_id
      AND (
          v_course_role = 'instructor'
          OR (v_course_role = 'ta' AND EXISTS (
              SELECT 1 FROM public.exam_graders AS g
              WHERE g.exam_id = e.id AND g.grader_id = p_actor_id
          ))
          OR (v_course_role = 'student' AND e.is_published AND EXISTS (
              SELECT 1 FROM public.exam_assignments AS a
              WHERE a.exam_id = e.id AND a.student_id = p_actor_id AND a.status = 'active'
          ))
      );
    RETURN v_exams;
END;
$$;

-- An actor ID parameter is safe only behind the trusted backend boundary.
-- A browser must never gain EXECUTE merely by supplying an instructor UUID.
REVOKE EXECUTE ON FUNCTION public.viva_exam_settings_read(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_exam_settings_save(bigint, uuid, timestamptz, boolean, uuid[], timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_exam_graders_list(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_exam_read_visible(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_exam_list_visible(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_settings_read(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_exam_settings_save(bigint, uuid, timestamptz, boolean, uuid[], timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_exam_graders_list(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_exam_read_visible(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_exam_list_visible(uuid, bigint) TO service_role;

-- Make the new function signatures visible to PostgREST after commit.
NOTIFY pgrst, 'reload schema';
COMMIT;
