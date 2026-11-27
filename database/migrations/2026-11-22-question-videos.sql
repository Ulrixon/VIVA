-- 33. Question videos for an atomic exam submission. Apply after section 27.
-- Store a snapshot so editing an exam later cannot relabel a submitted recording.
CREATE TABLE IF NOT EXISTS public.submission_question_recordings (
    submission_id bigint PRIMARY KEY REFERENCES public.submissions(id) ON DELETE CASCADE,
    clips jsonb NOT NULL CHECK (jsonb_typeof(clips) = 'array' AND jsonb_array_length(clips) BETWEEN 1 AND 1000)
);
ALTER TABLE public.submission_question_recordings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.submission_question_recordings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.submission_question_recordings TO service_role;

CREATE OR REPLACE FUNCTION public.viva_submission_clips(p_submission_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT coalesce((SELECT clips FROM public.submission_question_recordings WHERE submission_id = p_submission_id), '[]'::jsonb);
$$;

CREATE OR REPLACE FUNCTION public.viva_submit_question_exam(
    p_actor_id uuid, p_exam_id bigint, p_video_upload_key text, p_report_upload_key text,
    p_video_final_key text, p_report_final_key text, p_clips jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    receipt jsonb;
    expected jsonb;
    provided jsonb;
    clip jsonb;
    prefix text := 'question-videos/' || p_exam_id::text || '/' || p_actor_id::text || '/';
BEGIN
    -- The exam save RPC locks this row before replacing question IDs.
    PERFORM 1 FROM public.exams WHERE id = p_exam_id FOR SHARE;
    receipt := public.viva_submit_exam(p_actor_id, p_exam_id, p_video_upload_key, p_report_upload_key, NULL, NULL);
    IF (receipt->>'replay')::boolean IS TRUE THEN
        IF public.viva_submission_clips((receipt->>'submission_id')::bigint) IS DISTINCT FROM p_clips THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'submission_upload_conflict';
        END IF;
        RETURN receipt;
    END IF;
    IF jsonb_typeof(p_clips) IS DISTINCT FROM 'array' OR jsonb_array_length(p_clips) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'question_set_changed';
    END IF;
    SELECT jsonb_agg(q.id::text ORDER BY q.question_number, q.id) INTO expected
        FROM public.questions q WHERE q.exam_id = p_exam_id;
    SELECT jsonb_agg(c->>'question_id' ORDER BY n) INTO provided
        FROM jsonb_array_elements(p_clips) WITH ORDINALITY AS items(c,n);
    IF provided IS DISTINCT FROM expected THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'question_set_changed';
    END IF;
    FOR clip IN SELECT value FROM jsonb_array_elements(p_clips) LOOP
        IF NOT coalesce((clip->>'key') ~ ('^' || prefix || (clip->>'question_id') || '/[a-f0-9-]{36}\.(mp4|webm)$'), false) THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
        END IF;
    END LOOP;
    IF p_video_final_key IS NOT NULL OR p_report_final_key IS NOT NULL THEN
        receipt := public.viva_submit_exam(p_actor_id, p_exam_id, p_video_upload_key, p_report_upload_key,
                                           p_video_final_key, p_report_final_key);
        INSERT INTO public.submission_question_recordings(submission_id, clips)
            VALUES ((receipt->>'submission_id')::bigint, p_clips);
    END IF;
    RETURN receipt;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_clips(bigint),
    public.viva_submit_question_exam(uuid,bigint,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_clips(bigint),
    public.viva_submit_question_exam(uuid,bigint,text,text,text,text,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
