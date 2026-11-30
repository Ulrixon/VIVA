-- =====================================================================
-- 27. SERVER-ONLY ATOMIC VIDEO + REPORT SUBMISSION
-- =====================================================================
-- Additive migration for POST /SubmitExam. The backend verifies both signed
-- uploads and conditionally copies each to a unique private final key before
-- this function links them. Source identity makes retries durable; final keys
-- are never browser upload targets. A competing successful retry wins once.
-- The API best-effort removes known-unlinked final copies. Interrupted
-- requests and staged uploads still need a reviewed reference-aware retention
-- policy; this migration installs no storage sweeper.
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS report_uploaded_at TIMESTAMPTZ;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS video_upload_key text;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS report_upload_key text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_submission_video_upload_key
    ON public.submissions (video_upload_key) WHERE video_upload_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.viva_submit_exam(
    p_actor_id uuid,
    p_exam_id bigint,
    p_video_upload_key text,
    p_report_upload_key text,
    p_video_final_key text DEFAULT NULL,
    p_report_final_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_role text;
    v_exam public.exams%ROWTYPE;
    v_submission public.submissions%ROWTYPE;
    v_prefix text;
BEGIN
    SELECT u.is_active, u.role INTO v_active, v_role
    FROM public.users AS u WHERE u.id = p_actor_id FOR SHARE;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'exam_not_found';
    END IF;
    PERFORM 1 FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id AND en.user_id = p_actor_id AND en.course_role = 'student'
    FOR SHARE;
    IF NOT FOUND OR v_role <> 'student' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_course_student';
    END IF;
    -- Lock order and the existing active-submission unique index serialize
    -- both this path and legacy viva_upload_complete for the same student.
    PERFORM 1 FROM public.exam_assignments AS a
    WHERE a.exam_id = p_exam_id AND a.student_id = p_actor_id AND a.status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_rostered';
    END IF;
    v_prefix := 'uploads/' || p_exam_id::text || '/' || p_actor_id::text || '/';
    IF p_video_upload_key IS NULL OR p_report_upload_key IS NULL
       OR left(p_video_upload_key, length(v_prefix)) <> v_prefix
       OR left(p_report_upload_key, length(v_prefix)) <> v_prefix
       OR p_video_upload_key = p_report_upload_key THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
    END IF;

    SELECT * INTO v_submission FROM public.submissions AS s
    WHERE s.video_upload_key = p_video_upload_key;
    IF FOUND THEN
        IF v_submission.student_id <> p_actor_id OR v_submission.exam_id <> p_exam_id THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
        END IF;
        IF v_submission.report_upload_key IS DISTINCT FROM p_report_upload_key THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'submission_upload_conflict';
        END IF;
        RETURN jsonb_build_object('submission_id', v_submission.id::text,
            'exam_id', v_submission.exam_id::text, 'student_id', v_submission.student_id::text,
            'status', v_submission.status, 'uploaded_at', v_submission.uploaded_at, 'replay', true);
    END IF;
    -- A staged video already finalized by the legacy API cannot become a
    -- second submission through this path, even on a multiple-attempt exam.
    IF EXISTS (SELECT 1 FROM public.submissions AS s WHERE s.video_r2_key = p_video_upload_key) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'submission_upload_conflict';
    END IF;
    IF p_video_final_key IS NULL AND p_report_final_key IS NULL THEN
        RETURN jsonb_build_object('found', false); -- nonempty body on Python Workers; no side effects
    END IF;
    v_prefix := 'submissions/' || p_exam_id::text || '/' || p_actor_id::text || '/';
    IF p_video_final_key IS NULL OR p_report_final_key IS NULL
       OR left(p_video_final_key, length(v_prefix)) <> v_prefix
       OR left(p_report_final_key, length(v_prefix)) <> v_prefix
       OR p_video_final_key = p_report_final_key THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
    END IF;
    IF v_exam.is_published IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_not_published';
    END IF;
    IF v_exam.due_at IS NOT NULL AND v_exam.due_at <= now() THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_closed';
    END IF;
    IF v_exam.allow_multiple_attempts IS NOT TRUE AND EXISTS (
        SELECT 1 FROM public.submissions AS s WHERE s.exam_id = p_exam_id AND s.student_id = p_actor_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'resubmission_not_allowed';
    END IF;
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'grades_locked';
    END IF;
    UPDATE public.submissions AS s SET is_active = false
    WHERE s.exam_id = p_exam_id AND s.student_id = p_actor_id AND s.is_active;
    INSERT INTO public.submissions (exam_id, student_id, video_r2_key, report_r2_key, video_upload_key, report_upload_key, report_uploaded_at)
    VALUES (p_exam_id, p_actor_id, p_video_final_key, p_report_final_key, p_video_upload_key, p_report_upload_key, now())
    RETURNING * INTO v_submission;
    RETURN jsonb_build_object('submission_id', v_submission.id::text,
        'exam_id', v_submission.exam_id::text, 'student_id', v_submission.student_id::text,
        'status', v_submission.status, 'uploaded_at', v_submission.uploaded_at, 'replay', false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submit_exam(uuid, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submit_exam(uuid, bigint, text, text, text, text) TO service_role;

-- Replace the legacy RPC too: its signed video token must replay an
-- existing atomic pair instead of superseding it with a staging-only row.
CREATE OR REPLACE FUNCTION public.viva_upload_complete(
    p_actor_id uuid,
    p_exam_id bigint,
    p_video_r2_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_submission public.submissions%ROWTYPE;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'exam_not_found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'student'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_course_student';
    END IF;
    PERFORM 1 FROM public.exam_assignments AS a
    WHERE a.exam_id = p_exam_id
      AND a.student_id = p_actor_id
      AND a.status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_rostered';
    END IF;

    -- A video finalized with its PDF now lives at an immutable final key.
    -- Its original signed upload token must replay that canonical pair, not
    -- create a new video-only submission from the still-present staging key.
    SELECT * INTO v_submission FROM public.submissions AS s
    WHERE s.video_r2_key = p_video_r2_key OR s.video_upload_key = p_video_r2_key
    ORDER BY CASE WHEN s.video_upload_key = p_video_r2_key THEN 0 ELSE 1 END
    LIMIT 1;
    IF FOUND THEN
        IF v_submission.student_id <> p_actor_id OR v_submission.exam_id <> p_exam_id THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
        END IF;
        RETURN jsonb_build_object(
            'submission_id', v_submission.id, 'uploaded_at', v_submission.uploaded_at, 'replay', true);
    END IF;

    IF v_exam.is_published IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_not_published';
    END IF;
    IF v_exam.due_at IS NOT NULL AND v_exam.due_at <= now() THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_closed';
    END IF;
    IF v_exam.allow_multiple_attempts IS NOT TRUE AND EXISTS (
        SELECT 1 FROM public.submissions AS s
        WHERE s.exam_id = p_exam_id AND s.student_id = p_actor_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'resubmission_not_allowed';
    END IF;
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'grades_locked';
    END IF;

    UPDATE public.submissions AS s
    SET is_active = FALSE
    WHERE s.exam_id = p_exam_id AND s.student_id = p_actor_id AND s.is_active;
    INSERT INTO public.submissions (exam_id, student_id, video_r2_key)
    VALUES (p_exam_id, p_actor_id, p_video_r2_key)
    RETURNING * INTO v_submission;
    RETURN jsonb_build_object(
        'submission_id', v_submission.id, 'uploaded_at', v_submission.uploaded_at, 'replay', false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_upload_complete(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_upload_complete(uuid, bigint, text) TO service_role;

-- Retain legacy report attachment, but protect atomic pairs and replay their source tokens.
CREATE OR REPLACE FUNCTION public.viva_report_attach(
    p_actor_id uuid,
    p_exam_id bigint,
    p_report_r2_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_submission public.submissions%ROWTYPE;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'exam_not_found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'student'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_course_student';
    END IF;
    PERFORM 1 FROM public.exam_assignments AS a
    WHERE a.exam_id = p_exam_id
      AND a.student_id = p_actor_id
      AND a.status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_rostered';
    END IF;

    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.report_r2_key = p_report_r2_key OR s.report_upload_key = p_report_r2_key;
    IF FOUND THEN
        IF v_submission.student_id <> p_actor_id OR v_submission.exam_id <> p_exam_id THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
        END IF;
        -- Earlier atomic migrations committed both files at uploaded_at but
        -- had no report timestamp. Preserve a usable replay without backfill.
        RETURN jsonb_build_object(
            'submission_id', v_submission.id,
            'attached_at', COALESCE(v_submission.report_uploaded_at,
                CASE WHEN v_submission.report_upload_key IS NOT NULL THEN v_submission.uploaded_at END),
            'replay', true);
    END IF;

    IF v_exam.is_published IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_not_published';
    END IF;
    IF v_exam.due_at IS NOT NULL AND v_exam.due_at <= now() THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'exam_closed';
    END IF;
    SELECT * INTO v_submission FROM public.submissions AS s
    WHERE s.exam_id = p_exam_id AND s.student_id = p_actor_id AND s.is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'submission_required';
    END IF;
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'grades_locked';
    END IF;

    -- Atomic submissions are immutable pairs. Legacy callers may replay the
    -- original report token above, but cannot replace a confirmed pair's PDF.
    IF v_submission.video_upload_key IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'submission_upload_conflict';
    END IF;

    UPDATE public.submissions AS s
    SET report_r2_key = p_report_r2_key, report_uploaded_at = now()
    WHERE s.id = v_submission.id
    RETURNING * INTO v_submission;
    RETURN jsonb_build_object(
        'submission_id', v_submission.id, 'attached_at', v_submission.report_uploaded_at, 'replay', false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_report_attach(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_report_attach(uuid, bigint, text) TO service_role;

NOTIFY pgrst, 'reload schema';
