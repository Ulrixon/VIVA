-- Task 20.5: completed pairs only. The metric is the single-submission term of 20.3 mean_total_gap.
CREATE OR REPLACE FUNCTION public.viva_disagreement_review(p_actor_id uuid, p_exam_id bigint, p_submission_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    agreed jsonb;
    ranked jsonb;
    detail jsonb;
    citations jsonb := '[]';
BEGIN
    -- Reuse the authorized course-instructor scope, active roster, rubric and finished-pair rules.
    agreed := public.viva_grader_agreement(p_actor_id,p_exam_id);
    WITH totals AS (
        SELECT p.submission_id, p.grader_a, p.grader_b, abs(sum(p.points_a) - sum(p.points_b)) AS gap
        FROM jsonb_to_recordset(agreed->'pairs') p(submission_id bigint, grader_a uuid, grader_b uuid,
            points_a numeric, points_b numeric)
        JOIN public.submission_graders ga ON ga.submission_id=p.submission_id AND ga.grader_id=p.grader_a
        JOIN public.submission_graders gb ON gb.submission_id=p.submission_id AND gb.grader_id=p.grader_b
        WHERE ga.is_second_grader <> gb.is_second_grader AND NOT EXISTS (
            SELECT 1 FROM public.submission_graders unfinished WHERE unfinished.submission_id=p.submission_id
            AND NOT public.viva_grader_finished(p.submission_id, unfinished.grader_id))
        GROUP BY p.submission_id,p.grader_a,p.grader_b
        HAVING count(*)=jsonb_array_length(agreed->'criteria')
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('submission_id', t.submission_id::text,
        'student', coalesce(u.full_name,u.email), 'grader_a',t.grader_a,'grader_b',t.grader_b,
        'gap',trim_scale(t.gap)::text) ORDER BY t.gap DESC,t.submission_id,t.grader_a,t.grader_b),'[]'::jsonb)
    INTO ranked FROM totals t JOIN public.submissions s ON s.id=t.submission_id JOIN public.users u ON u.id=s.student_id;
    IF p_submission_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ranked) r WHERE r->>'submission_id'=p_submission_id::text) THEN
            RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='Completed pair unavailable';
        END IF;
        detail := public.viva_double_grading_read(p_actor_id,p_submission_id);
        IF detail->>'complete' IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='Completed pair unavailable';
        END IF;
        SELECT coalesce(jsonb_agg(jsonb_build_object('suggestion_id', a.id::text,'criterion_id',a.criterion_id::text,
            'segment_id',t.id::text,'start_ms',t.start_ms,'text',t.text) ORDER BY t.start_ms,t.id,a.id),'[]'::jsonb)
        INTO citations FROM public.ai_suggestions a
        JOIN public.ai_suggestion_citations c ON c.suggestion_id=a.id AND c.submission_id=a.submission_id
        JOIN public.transcript_segments t ON t.id=c.segment_id AND t.submission_id=c.submission_id
        WHERE a.submission_id=p_submission_id AND a.status='supported' AND EXISTS (
            SELECT 1 FROM public.criterion_scores cs JOIN public.submission_graders sg
            ON sg.submission_id=cs.submission_id AND sg.grader_id=cs.grader_id
            WHERE cs.submission_id=a.submission_id AND cs.criterion_id=a.criterion_id AND cs.ai_suggestion_id=a.id)
        AND NOT EXISTS (SELECT 1 FROM public.ai_suggestion_citations other JOIN public.transcript_segments seg
            ON seg.id=other.segment_id AND seg.submission_id=other.submission_id
            WHERE other.suggestion_id=a.id AND seg.speaker<>'student');
    END IF;
    RETURN jsonb_build_object('exam_id',p_exam_id::text,'pairs',ranked,'detail',detail,'citations',citations);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_disagreement_review(uuid,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_disagreement_review(uuid,bigint,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
