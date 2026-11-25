-- Drafts are produced by 19.2. A review operates on one immutable draft ID.
CREATE TABLE IF NOT EXISTS public.grading_summary_drafts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id bigint NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    original_text text NOT NULL CHECK (length(btrim(original_text)) > 0 AND length(original_text) <= 4000),
    decision text CHECK (decision IN ('Accepted', 'Accepted with edits', 'Discarded'))
);
CREATE INDEX IF NOT EXISTS grading_summary_drafts_latest ON public.grading_summary_drafts(submission_id, id DESC);
ALTER TABLE public.grading_summary_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.grading_summary_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.grading_summary_drafts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.grading_summary_drafts_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.viva_summary_review(
    p_actor_id uuid, p_submission_id bigint, p_action text DEFAULT 'read',
    p_draft_id bigint DEFAULT NULL, p_text text DEFAULT NULL, p_expected_comment text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    work public.submissions%ROWTYPE;
    draft public.grading_summary_drafts%ROWTYPE;
    outcome text;
    locked boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor_id AND is_active) THEN
        RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='Inactive account';
    END IF;
    SELECT * INTO work FROM public.submissions WHERE id = p_submission_id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='Submission unavailable'; END IF;
    -- Approval locks the exam before its submissions; use the same order.
    IF p_action <> 'read' THEN
        PERFORM id FROM public.exams WHERE id = work.exam_id FOR UPDATE;
        SELECT * INTO work FROM public.submissions WHERE id = p_submission_id FOR UPDATE;
    END IF;
    IF NOT work.is_active OR EXISTS (
        SELECT 1 FROM public.submission_graders second WHERE second.submission_id=work.id
        AND second.grader_id=p_actor_id AND second.is_second_grader
    ) OR NOT EXISTS (
        SELECT 1 FROM public.exam_assignments a JOIN public.exams e ON e.id = a.exam_id
        JOIN public.enrollments en ON en.course_id = e.course_id AND en.user_id = p_actor_id
        WHERE a.exam_id = work.exam_id AND a.student_id = work.student_id AND a.status = 'active'
        AND (en.course_role = 'instructor' OR (en.course_role = 'ta' AND EXISTS (
            SELECT 1 FROM public.submission_graders g WHERE g.submission_id = work.id AND g.grader_id = p_actor_id AND NOT g.is_second_grader)))
    ) THEN RAISE EXCEPTION USING ERRCODE='PT403', MESSAGE='Summary review is not permitted'; END IF;
    locked := work.status = 'approved' OR EXISTS (SELECT 1 FROM public.grade_approvals WHERE exam_id = work.exam_id);
    SELECT * INTO draft FROM public.grading_summary_drafts WHERE submission_id = work.id ORDER BY id DESC LIMIT 1;
    IF p_action IS DISTINCT FROM 'read' THEN
        IF p_action IS NULL OR p_action NOT IN ('accept','discard') THEN
            RAISE EXCEPTION USING ERRCODE='PT422', MESSAGE='Invalid decision';
        END IF;
        IF locked OR draft.id IS NULL OR draft.id IS DISTINCT FROM p_draft_id OR draft.decision IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='Draft unavailable for review';
        END IF;
        IF p_action = 'accept' THEN
            IF work.final_comment IS DISTINCT FROM p_expected_comment THEN
                RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='Saved comment changed';
            END IF;
            IF p_text IS NULL OR btrim(p_text) = '' OR length(p_text) > 4000 THEN
                RAISE EXCEPTION USING ERRCODE='PT422', MESSAGE='Invalid comment';
            END IF;
            outcome := CASE WHEN p_text = draft.original_text THEN 'Accepted' ELSE 'Accepted with edits' END;
            UPDATE public.submissions SET final_comment = p_text WHERE id = work.id;
            work.final_comment := p_text;
        ELSE
            outcome := 'Discarded';
        END IF;
        UPDATE public.grading_summary_drafts SET decision = outcome WHERE id = draft.id;
        draft.decision := outcome;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, new_value)
        VALUES (p_actor_id, 'summary.reviewed', 'grading_summary_draft', draft.id::text, work.id,
            jsonb_build_object('decision', outcome));
    END IF;
    RETURN jsonb_build_object('submission_id', work.id::text, 'saved_comment', work.final_comment, 'locked', locked,
        'decision', draft.decision, 'draft', CASE WHEN draft.id IS NOT NULL AND draft.decision IS NULL AND NOT locked THEN
            jsonb_build_object('id', draft.id::text, 'text', draft.original_text) END);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_review(uuid,bigint,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_review(uuid,bigint,text,bigint,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
