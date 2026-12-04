-- 36. Student feedback for GET /Feedback (task 16.1). Read-only; can be applied on its own.
-- Copied verbatim from database/viva_schema.sql section 36; see that section for the access rules.
-- Hosted databases had no migration for it, so /Feedback returned 503 until it was applied.
CREATE OR REPLACE FUNCTION public.viva_student_feedback(
    p_actor_id uuid,
    p_submission_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_submission public.submissions%ROWTYPE;
    v_course_id bigint;
    v_main uuid;
    v_reply jsonb;
    v_criteria jsonb;
    v_incomplete boolean;
BEGIN
    SELECT u.is_active INTO v_active FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID is required';
    END IF;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    SELECT e.course_id INTO v_course_id FROM public.exams AS e WHERE e.id = v_submission.exam_id;
    IF v_submission.student_id <> p_actor_id
       OR NOT EXISTS (
           SELECT 1 FROM public.enrollments AS en
           WHERE en.course_id = v_course_id AND en.user_id = p_actor_id AND en.course_role = 'student')
       OR NOT EXISTS (
           SELECT 1 FROM public.exam_assignments AS a
           WHERE a.exam_id = v_submission.exam_id AND a.student_id = p_actor_id AND a.status = 'active') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Feedback access is not permitted';
    END IF;

    v_reply := jsonb_build_object(
        'student_id', v_submission.student_id::text,
        'exam_id', v_submission.exam_id::text,
        'submission_id', v_submission.id::text
    );
    IF NOT v_submission.is_active OR v_submission.status <> 'approved'
       OR NOT EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        RETURN v_reply || jsonb_build_object('approved', false);
    END IF;

    SELECT sg.grader_id INTO v_main
    FROM public.submission_graders AS sg
    WHERE sg.submission_id = v_submission.id AND NOT sg.is_second_grader;

    SELECT bool_or(cs.id IS NULL),
           jsonb_agg(jsonb_build_object(
               'criterion_id', rc.id::text,
               'name', rc.name,
               'score', trim_scale(cs.points)::text,
               'max_points', trim_scale(rc.max_points)::text,
               'comment', cs.comment,
               'evidence_start_ms', (
                   SELECT min(gi.start_ms) FROM public.grader_intervals AS gi
                   WHERE gi.submission_id = v_submission.id
                     AND gi.grader_id = v_main
                     AND gi.criterion_id = rc.id)
           ) ORDER BY rc.position)
    INTO v_incomplete, v_criteria
    FROM public.rubric_criteria AS rc
    LEFT JOIN public.criterion_scores AS cs
      ON cs.submission_id = v_submission.id AND cs.criterion_id = rc.id AND cs.grader_id = v_main
    WHERE rc.exam_id = v_submission.exam_id;

    -- No main grader leaves every score NULL; no criteria leaves v_incomplete NULL.
    IF v_incomplete IS NOT FALSE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Approved grades are incomplete';
    END IF;

    RETURN v_reply || jsonb_build_object(
        'approved', true,
        'final_comment', v_submission.final_comment,
        'criteria', v_criteria,
        'storage', jsonb_build_object('video_key', v_submission.video_r2_key)
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_student_feedback(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_student_feedback(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
