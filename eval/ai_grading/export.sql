-- Task 13.6: export AI suggestions and hand grades for chosen exams (read-only).
-- Run in the Supabase SQL Editor, then Export > CSV, and save the file as
-- eval/ai_grading/data/export.csv (Git-ignored). Edit the exam IDs below.
--
-- One row per submission, criterion and grader. A (submission, criterion)
-- with an AI suggestion but no hand score has one row with an empty grader.
-- No names, emails, comments, rationales or transcripts are exported; graders
-- are labeled grader_1, grader_2, ... in this export only.
--
-- The AI suggestion compared is the one the grader started from
-- (criterion_scores.ai_suggestion_id), else the newest one, as task 13.5 shows.
with params as (
    select array[17]::bigint[] as exam_ids
),
subs as (
    select s.id, s.exam_id
    from public.submissions as s, params as p
    where s.exam_id = any (p.exam_ids) and s.is_active
),
ai as (
    select a.*,
           row_number() over w as newest_rank,
           min(a.created_at) over (partition by a.submission_id, a.criterion_id) as first_at
    from public.ai_suggestions as a
    join subs as s on s.id = a.submission_id
    window w as (partition by a.submission_id, a.criterion_id order by a.created_at desc, a.id desc)
),
graders as (
    select g.grader_id, 'grader_' || dense_rank() over (order by g.grader_id) as label
    from (select distinct cs.grader_id
          from public.criterion_scores as cs
          join subs as s on s.id = cs.submission_id) as g
)
select
    e.id                                   as exam_id,
    e.title                                as exam_title,
    s.id                                   as submission_id,
    c.id                                   as criterion_id,
    c.position                             as criterion_position,
    c.name                                 as criterion_name,
    c.max_points,
    coalesce(linked.status, newest.status) as ai_status,
    case when linked.id is not null then linked.suggested_points else newest.suggested_points end as ai_points,
    coalesce(linked.model_name, newest.model_name)         as ai_model,
    coalesce(linked.prompt_version, newest.prompt_version) as ai_prompt_version,
    to_char(newest.first_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ai_first_at,
    g.label                                as grader,
    coalesce(sg.is_second_grader, false)   as is_second_grader,
    cs.points                              as hand_points,
    cs.decision,
    to_char(cs.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as hand_updated_at
from subs as s
join public.exams as e on e.id = s.exam_id
join public.rubric_criteria as c on c.exam_id = s.exam_id
left join ai as newest on newest.submission_id = s.id and newest.criterion_id = c.id and newest.newest_rank = 1
left join public.criterion_scores as cs on cs.submission_id = s.id and cs.criterion_id = c.id
left join public.ai_suggestions as linked on linked.id = cs.ai_suggestion_id
left join graders as g on g.grader_id = cs.grader_id
left join public.submission_graders as sg on sg.submission_id = s.id and sg.grader_id = cs.grader_id
where newest.id is not null or cs.id is not null
order by e.id, s.id, c.position, g.label;
