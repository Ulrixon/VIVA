-- =====================================================================
-- VIVA (Voice-Interactive Vetting System) Database Schema
-- Target: Supabase PostgreSQL 15
--
-- Conventions
--   Primary keys    BIGINT identity columns, except users.id, which is the
--                   Supabase Auth UUID.
--   Timestamps      TIMESTAMPTZ, so deadlines and upload times are stored
--                   in UTC and compared correctly across time zones.
--   Media times     INTEGER milliseconds, matching AssemblyAI timestamps
--                   and avoiding floating-point rounding when seeking video.
--   Grade records   Foreign keys from scores and submissions use
--                   ON DELETE RESTRICT. Grades are student education
--                   records and are never removed as a side effect of
--                   deleting a user, course, or exam. Deactivate users
--                   instead of deleting them.
--   Security        Row Level Security is enabled on every table. See the
--                   ROW LEVEL SECURITY section at the end of the file.
--
-- Sections
--   1. Users and courses
--   2. Exams and rubrics
--   3. Rosters and grader assignments
--   4. Submissions and transcripts
--   5. AI suggestions and citations
--   6. Grading
--   7. Audit log
--   8. Indexes
--   9. Profile creation on signup
--  10. Row Level Security
--  11. Catalog documentation (COMMENT ON)
--  12. Server-only exam functions (settings, graders, visible exams)
--  13. Server-only student exam list
--  14. Server-only exam creation
--  15. Server-only exam update
--  16. Server-only exam read for editing
--  17. Server-only upload eligibility
--  18. Server-only submission reads (class list, one submission)
--  19. Server-only upload completion (POST /CompleteUpload)
--  20. Server-only grade export (Canvas CSV)
--  21. Server-only score save (one main grader per submission)
--  22. Server-only transcription jobs (claim, save, retry)
--  23. Server-only speaker swap
--  24. Server-only transcript read
--  25. Server-only report attachment (POST /CompleteUpload, reports)
--  26. Server-only student exam read (instructions and question prompts)
--  27. Server-only atomic video + report submission
--  28. Server-only grade approval (read the state, approve once)
--  29. Server-only preliminary grading jobs (AI suggestions, audit rows)
--  30. Server-only grader agreement (score pairs for GET /GraderAgreement)
--  31. Server-only double grading read (blind until both graders finish)
--  32. Server-only administration (accounts, courses, course staff)
--  33. Question videos for an atomic exam submission
--  34. Server-only exam statistics (dashboard numbers, task 17.1)
--  35. Server-only TA drift read (score totals for GET /TaDrift)
--
-- Change history
--   2026-10-03  Initial schema: users, courses, exams, rubrics, rosters,
--               submissions, transcripts, AI suggestions, grading, and an
--               append-only audit log, with RLS on every table.
--   2026-10-03  Roles decisions (task 4.2): 'ta' removed as an account
--               role (TA is a course role in enrollments only); added
--               roster_invites; rostering a student enrolls them in the
--               course; pending invites are claimed when the email is
--               verified, not at signup.
--   2026-10-05  Moved to database/viva_schema.sql with the setup scripts.
--   2026-10-12  Exam settings (task 6.7): five server-only functions for
--               settings reads and atomic saves, eligible graders, and
--               permission-filtered exam reads (section 12). Added no
--               columns and no browser RLS grants.
--   2026-10-18  Section 12 folded into this file from the separate
--               migration database/migrations/20261012_exam_settings.sql,
--               which was removed. A database that already ran the earlier
--               version of this file needs section 12 applied on its own;
--               its statements are CREATE OR REPLACE and safe to rerun.
--   2026-10-19  Student exam list (task 8.2): viva_student_exams_list
--               returns the caller's published, actively rostered exams
--               across all their courses, each with their active
--               submission (section 13). Uses existing indexes; no new
--               columns or browser RLS grants. Like section 12, it can be
--               applied on its own to an existing database.
--   2026-10-19  Exam creation (task 6.4): viva_exam_create saves an exam
--               with its questions, rubric criteria and levels, and an
--               exam.created audit row, in one transaction (section 14).
--               No new columns or browser RLS grants; can be applied on
--               its own like sections 12 and 13.
--   2026-10-21  Exam creation accepts an empty rubric (the Exam Builder
--               adds rubrics in a later step) and defaults
--               allow_multiple_attempts to true (section 14).
--   2026-10-21  Exam update (PUT /UpdateAssignment): viva_exam_update
--               changes title, instructions, allow_multiple_attempts,
--               questions or rubric of a saved exam, with a revision check;
--               questions and rubric lock after the first submission
--               (section 15). Section 14's create now shares four helpers
--               with it (content check, question and rubric replacement,
--               exam JSON). No new columns or browser RLS grants.
--   2026-10-21  Exam read for editing (GET /exams/{exam_id}/content):
--               viva_exam_read_content returns the whole exam to the
--               course's instructors (section 16). Exam JSON now includes
--               content_locked.
--   2026-10-19  Exam roster (tasks 7.3, 7.4): viva_roster_read and
--               viva_roster_write back GET /StudentList, POST
--               /UploadStudentList (saves valid entries, lists rejected)
--               and PUT /UpdateStudentList (all-or-nothing). They use
--               viva_verified_accounts, a SECURITY DEFINER lookup of
--               auth.users.email_confirmed_at callable by service_role
--               only. All three are in the roster block of section 12.
--   2026-10-25  Upload eligibility (task 9.3): viva_upload_eligibility
--               returns the facts POST /UploadUrl checks (exam exists,
--               course student, active roster row, published, deadline
--               passed, earlier submission, allow_multiple_attempts) in one
--               read (section 17). No new columns or browser RLS grants;
--               can be applied on its own like sections 12 to 16.
--   2026-11-04  Submission reads (task 11.1): viva_class_submissions_list
--               (GET /ClassSubmissions: every actively rostered student with
--               their active submission or null, whole-exam counts
--               including pending invites, 100 per page) and
--               viva_submission_read (GET /IndividualSubmission), with
--               shared helpers viva_submission_fields,
--               viva_submission_student, viva_submission_summary and
--               viva_submission_staff_access (section 18). Course TAs read
--               through exam_graders; students read only their own work,
--               including earlier attempts. Work by students removed from
--               the roster is hidden from everyone. No new columns, indexes or browser
--               RLS grants; can be applied on its own like sections 12-17.
--   2026-11-04  Upload completion (task 9.4): viva_upload_complete links a
--               verified video to the student's submission in one
--               transaction (section 19). Pending uploads live in a signed
--               token the backend checks, so no upload table is added
--               (approved by the schema owner, Anil Kommineni). No new
--               columns or browser RLS grants.
--   2026-11-06  Grade export (task 15.2): viva_grade_export returns the
--               final score and final_comment of every approved active
--               submission in an approved exam, for GET /ExportGrades
--               (Canvas CSV), and writes a grades.exported audit row
--               (section 20). No new columns, indexes or browser RLS
--               grants; can be applied on its own like sections 12-19.
--   2026-11-06  Score save (task 12.1 contract, option A): viva_score_submit
--               saves one criterion score for POST /SubmitScore. The first
--               grader to save a main score becomes the submission's main
--               grader (a submission_graders row with is_second_grader =
--               FALSE); other graders get PT409 unless an instructor takes
--               over. Section 20 now exports only the main grader's scores
--               (section 21). No new columns, indexes or browser RLS
--               grants; can be applied on its own like sections 12-20.
--   2026-11-06  Transcription jobs (tasks 10.1-10.4, PR #49 worker):
--               viva_transcription_claim, viva_transcript_save and
--               viva_transcription_fail (section 22). Three attempts per
--               recording, then status 'error'; a crashed job is claimed
--               again after its lease. Saving maps the speaker with the most
--               speech to 'student' and the next to 'examiner' (task 10.5).
--               New column transcripts.claimed_at (added by section 22 on an
--               existing database).
--   2026-11-06  Speaker swap (task 10.5): viva_speakers_swap for POST
--               /SwapSpeakers (section 23). No new columns or browser RLS
--               grants.
--   2026-11-08  Transcript read (task 10.3 demo): viva_transcript_read
--               returns a submission's numbered segments and speaker
--               mapping for GET /Transcript (section 24), to the same
--               people who may read the submission. No new columns,
--               indexes or browser RLS grants.
--   2026-11-11  Report attachment (task 9.4, upload contract C2):
--               viva_report_attach links a verified PDF report in the
--               reports bucket to the student's active submission
--               (section 25). A video must be completed first. New column
--               submissions.report_uploaded_at (added by section 25 on an
--               existing database). No new browser RLS grants.
--   2026-11-11  Student exam read: viva_student_exam_read returns an
--               exam's instructions and question prompts, never sample
--               answers or the rubric, to students who may take it, for
--               GET /StudentExam (section 26). No new columns, indexes or
--               browser RLS grants.
--   2026-11-20  Marked intervals (task 12.2): viva_score_submit takes
--               p_intervals and replaces the caller's grader_intervals for
--               the submission in the same transaction (section 21). No
--               new columns, indexes or browser RLS grants; can be applied
--               on its own like sections 12-20.
--   2026-11-20  Grade approval (task 12.4): viva_grade_approval_read and
--               viva_grade_approve, for GET /GradeApproval and POST
--               /ApproveGrades (section 28). An instructor approves an
--               exam once, only when every active submission has a
--               complete main-grader score; approval writes
--               grade_approvals, sets those submissions to 'approved' and
--               writes a grades.approved audit row. No new columns,
--               indexes or browser RLS grants; can be applied on its own.
--   2026-11-20  Grader agreement (task 20.3): viva_grader_agreement
--               returns pairs of criterion scores from two graders on the
--               same submission, for GET /GraderAgreement (section 30).
--               Read-only. No new columns, indexes or browser RLS grants.
--   2026-11-21  Audited interval changes (task 12.5): when p_intervals is
--               given, the score's audit row holds the caller's intervals
--               before and after (section 21). Same signature.
--   2026-11-21  Preliminary grading jobs (task 13.2 slice B, audit rows for
--               task 12.5): new table grading_jobs (RLS on, no browser
--               grants) and server-only start, status, claim, complete and
--               fail functions that save AI suggestions with checked
--               citations and write ai_grading.* audit rows (section 29).
--               Can be applied on its own after sections 1-27.
--   2026-11-21  Grader speaker corrections: rerun sections 23 and 24
--               together. Single-segment and all-student edits preserve
--               segment IDs and record the original label and a revision.
--   2026-11-21  Finished graders only (task 20.4): viva_grader_finished
--               (a grader scored every criterion) in section 30;
--               viva_grader_agreement pairs only graders who have both
--               finished. Same signature. Apply section 30 before 31.
--   2026-11-21  Double grading reads (task 20.2):
--               viva_double_grading_read for GET /DoubleGrading, which
--               returns each grader's scores and intervals and hides the
--               other graders' from a grader until every grader has
--               finished (section 31). Read-only. No new columns, indexes
--               or browser RLS grants; can be applied on its own.
--   2026-11-22  Administration (docs/Roles and Permissions.pdf §4.1, §6):
--               account list, role change and (de)activation for admins;
--               course creation by instructors; course staff (TAs by the
--               course instructor, co-instructors by an admin), each
--               change with an audit row (section 32). No new columns,
--               indexes or browser RLS grants; can be applied on its own.
--   2026-11-26  Exam statistics (task 17.1): viva_exam_statistics for the
--               dashboard API (task 17.2): summary, score distribution,
--               per-criterion averages, review time, AI-assist use and the
--               student table in one read-only reply (section 34). Adds
--               index idx_audit_submission; no new columns or browser RLS
--               grants; can be applied on its own.
--   2026-11-26  TA drift (task 20.6): viva_ta_drift_read for GET /TaDrift
--               returns, per rubric criterion, the count and total of the
--               course instructors' scores and of each TA's scores on the
--               exam's current submissions. A course instructor sees every
--               TA; a TA sees only themselves (section 35). Read-only. No
--               new columns, indexes or browser RLS grants; can be applied
--               on its own.
--   2026-11-26  Student feedback (task 16.1): viva_student_feedback for
--               GET /Feedback returns the owning student's approved
--               main-grader scores, comments and first evidence times
--               (section 36). Read-only. No new columns, indexes or
--               browser RLS grants; can be applied on its own.
--   2026-11-26  Grade lock on new attempts: viva_upload_complete (sections
--               19 and 27) and viva_submit_exam (section 27, also used by
--               section 33) now refuse a new attempt with PT409
--               grades_locked once the exam's grades are approved, as
--               section 28 already documented; replays still return the
--               stored result. Reapply sections 19 and 27 (or
--               migrations/2026-11-11-submit-exam.sql) on hosted.
-- =====================================================================


-- =====================================================================
-- 1. USERS AND COURSES
-- =====================================================================

-- ---------------------------------------------------------------------
-- users
-- One profile row for each Supabase Auth account.
--
-- Passwords, sessions, and email verification are managed by Supabase
-- Auth in auth.users; this table holds application data only.
--
-- role       Account role: student, instructor, or admin. TA is not an
--            account role; a TA is a student account that holds the TA
--            course role in enrollments. The authoritative value for
--            permission checks is the role claim in the user's
--            app_metadata, which only the backend can modify. This column
--            is a copy and must be updated together with app_metadata.
--            New accounts always start as 'student'.
-- email      Restricted to vt.edu addresses.
-- sis_user_id  Student SIS ID, used to match rows in the Canvas CSV export.
-- is_active  Set to FALSE to disable an account without losing its
--            grading history.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email         VARCHAR(255) NOT NULL UNIQUE
                  CHECK (lower(email) LIKE '%@vt.edu'),
    full_name     VARCHAR(255),
    role          VARCHAR(20) NOT NULL DEFAULT 'student'
                  CHECK (role IN ('student', 'instructor', 'admin')),
    sis_user_id   VARCHAR(64) UNIQUE,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- courses
-- A course section. Exams, rosters, and dashboard statistics are scoped
-- to a course.
--
-- A course is identified by code, term, and section together, so two
-- sections of the same course in one term are separate rows.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courses (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code          VARCHAR(40)  NOT NULL,                 -- e.g. CS 4520
    title         VARCHAR(255) NOT NULL,
    term          VARCHAR(40)  NOT NULL,                 -- e.g. Fall 2026
    section       VARCHAR(20)  NOT NULL DEFAULT '001',
    created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (code, term, section)
);

-- ---------------------------------------------------------------------
-- enrollments
-- Membership of a user in a course, with the role they hold in that
-- course.
--
-- course_role is separate from users.role because the same person can be
-- a TA in one course and a student in another. A user who has no
-- enrollment row for a course cannot see that course or its exams.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enrollments (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id     BIGINT NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    user_id       UUID   NOT NULL REFERENCES public.users(id)   ON DELETE CASCADE,
    course_role   VARCHAR(20) NOT NULL
                  CHECK (course_role IN ('student', 'ta', 'instructor')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, user_id)
);


-- =====================================================================
-- 2. EXAMS AND RUBRICS
-- =====================================================================

-- ---------------------------------------------------------------------
-- exams
-- An oral exam created by an instructor in the Exam Builder.
--
-- is_published  Unpublished exams are hidden from students.
-- due_at        Submission deadline.
-- allow_multiple_attempts  Whether a student may resubmit before the
--               deadline. Only the latest submission is active.
--
-- Deleting an exam removes its questions, rubric, and documents. A course
-- with exams cannot be deleted.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exams (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id     BIGINT NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
    title         VARCHAR(255) NOT NULL,
    instructions  TEXT,
    due_at        TIMESTAMPTZ,
    is_published  BOOLEAN NOT NULL DEFAULT FALSE,
    allow_multiple_attempts BOOLEAN NOT NULL DEFAULT TRUE,
    created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- questions
-- The questions a student answers in an exam.
--
-- question_number  Display order within the exam, starting at 1
--                  ("Question 1 of 3"). Unique within an exam.
-- sample_answer    Optional model answer. Included in the prompt sent to
--                  the AI grading assistant.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.questions (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id         BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    question_number INTEGER NOT NULL CHECK (question_number >= 1),
    prompt          TEXT NOT NULL,
    sample_answer   TEXT,
    UNIQUE (exam_id, question_number)
);

-- ---------------------------------------------------------------------
-- rubric_criteria
-- The criteria an exam is graded on. Each exam defines its own criteria.
--
-- position     Display order of the criterion in the rubric.
-- description  Definition shown to graders at all times in the grading
--              workspace.
-- max_points   Required. The exam total is the sum of max_points.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rubric_criteria (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    position      INTEGER NOT NULL CHECK (position >= 1),
    name          VARCHAR(255) NOT NULL,                 -- e.g. Conceptual Accuracy
    description   TEXT,
    max_points    NUMERIC(5,2) NOT NULL CHECK (max_points > 0),
    UNIQUE (exam_id, position)
);

-- ---------------------------------------------------------------------
-- rubric_levels
-- Named score levels within a criterion, such as Proficient (4 points) or
-- Developing (2 points).
--
-- The rule that points must not exceed the criterion's max_points spans
-- two tables, so the API validates it when the rubric is saved.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rubric_levels (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    criterion_id  BIGINT NOT NULL REFERENCES public.rubric_criteria(id) ON DELETE CASCADE,
    label         VARCHAR(80) NOT NULL,
    points        NUMERIC(5,2) NOT NULL CHECK (points >= 0),
    description   TEXT,
    UNIQUE (criterion_id, label)
);

-- ---------------------------------------------------------------------
-- exam_documents
-- Files an instructor attaches to an exam, such as a PDF of instructions.
--
-- The file itself is stored in Cloudflare R2. This table stores only the
-- object key and file details. Download links are generated on request
-- as short-lived signed URLs and are never stored.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exam_documents (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    r2_object_key TEXT NOT NULL UNIQUE,
    file_name     VARCHAR(255) NOT NULL,
    content_type  VARCHAR(100) NOT NULL,
    size_bytes    BIGINT NOT NULL CHECK (size_bytes > 0),
    uploaded_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
    uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- =====================================================================
-- 3. ROSTERS AND GRADER ASSIGNMENTS
-- =====================================================================

-- ---------------------------------------------------------------------
-- exam_assignments
-- The exam roster: which students may take an exam.
--
-- Each student appears at most once per exam. Removing a student sets
-- status to 'removed' instead of deleting the row, so the student loses
-- access but their existing submission and grades are preserved.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exam_assignments (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    student_id    UUID   NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    status        VARCHAR(20) NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'removed')),
    assigned_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
    assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (exam_id, student_id)
);

-- ---------------------------------------------------------------------
-- exam_graders
-- The TAs and instructors who grade an exam. An exam appears in the
-- grading queue of every user listed here.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exam_graders (
    exam_id       BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    grader_id     UUID   NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    PRIMARY KEY (exam_id, grader_id)
);

-- ---------------------------------------------------------------------
-- roster_invites
-- Roster entries for students who do not have a VIVA account yet.
--
-- A roster upload never rejects a vt.edu email just because no account
-- exists. Students with an account are added to exam_assignments
-- directly; everyone else gets a pending invite here. When that person
-- signs up and verifies their email, the invite is claimed: they are
-- added to the exam roster and enrolled in the course automatically.
--
-- email   Stored in lowercase, so matching at signup is exact.
-- status  pending    waiting for the student to sign up
--         claimed    converted into an exam_assignments row
--         cancelled  removed by the instructor before it was claimed
-- At most one pending invite per email per exam.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roster_invites (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    email         VARCHAR(255) NOT NULL
                  CHECK (email = lower(email) AND email LIKE '%@vt.edu'),
    status        VARCHAR(20) NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'claimed', 'cancelled')),
    invited_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    claimed_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at    TIMESTAMPTZ,
    CHECK ((status = 'claimed') = (claimed_by IS NOT NULL AND claimed_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roster_invites_pending
    ON public.roster_invites (exam_id, email) WHERE status = 'pending';

-- ---------------------------------------------------------------------
-- Automatic course enrollment for rostered students
-- Adding a student to an exam roster also enrolls them in the exam's
-- course as a student, if they are not already a member of that course.
-- An existing enrollment (for example as a TA) is left unchanged.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enroll_rostered_student()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.enrollments (course_id, user_id, course_role)
    SELECT e.course_id, NEW.student_id, 'student'
    FROM public.exams e
    WHERE e.id = NEW.exam_id
    ON CONFLICT (course_id, user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enroll_rostered_student ON public.exam_assignments;
CREATE TRIGGER trg_enroll_rostered_student
    AFTER INSERT OR UPDATE OF status ON public.exam_assignments
    FOR EACH ROW
    WHEN (NEW.status = 'active')
    EXECUTE FUNCTION public.enroll_rostered_student();


-- =====================================================================
-- 4. SUBMISSIONS AND TRANSCRIPTS
-- =====================================================================

-- ---------------------------------------------------------------------
-- submissions
-- A student's recorded answer to an exam, with an optional written report.
--
-- video_r2_key / report_r2_key
--               R2 object keys. Files are uploaded directly from the
--               browser to R2 and never pass through the backend.
--               Reports are in the reports bucket, videos in the
--               recordings bucket.
-- report_uploaded_at  When the current report was attached (section 25).
-- duration_ms   Recording length. Empty until transcription finishes.
-- status        Processing state:
--                 uploaded           file stored, waiting for transcription
--                 transcribing       transcription job in progress
--                 ready_for_grading  transcript saved
--                 error              transcription failed after all retries
--                 graded             all criteria scored
--                 approved           final grades approved by the instructor
-- error_message Reason shown when status is 'error'.
-- is_active     A student may resubmit before the deadline. Only one
--               submission per student and exam can be active; older
--               ones are kept with is_active = FALSE.
-- final_comment Overall comment exported to Canvas with the final score.
--
-- The composite foreign key to exam_assignments guarantees that only
-- students on the exam roster can submit.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.submissions (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL,
    student_id    UUID   NOT NULL,
    video_r2_key  TEXT NOT NULL UNIQUE,
    report_r2_key TEXT UNIQUE,
    report_uploaded_at TIMESTAMPTZ,
    duration_ms   INTEGER CHECK (duration_ms IS NULL OR duration_ms > 0),
    status        VARCHAR(30) NOT NULL DEFAULT 'uploaded'
                  CHECK (status IN ('uploaded', 'transcribing', 'ready_for_grading',
                                    'error', 'graded', 'approved')),
    error_message TEXT,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    final_comment TEXT,
    uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (exam_id, student_id)
        REFERENCES public.exam_assignments (exam_id, student_id) ON DELETE RESTRICT
);

-- At most one active submission per student per exam.
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_submission
    ON public.submissions (exam_id, student_id) WHERE is_active;

-- ---------------------------------------------------------------------
-- submission_graders
-- The grader responsible for a specific submission. A grader can save
-- scores only for submissions assigned to them.
--
-- is_second_grader  Marks the second grader when a submission is graded
--                   twice to check consistency between graders.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.submission_graders (
    submission_id    BIGINT NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    grader_id        UUID   NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    is_second_grader BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (submission_id, grader_id)
);

-- ---------------------------------------------------------------------
-- transcripts
-- The AssemblyAI transcription job and result for one submission.
--
-- assemblyai_id     AssemblyAI's transcript ID, used for debugging and
--                   re-fetching results.
-- speech_model      AssemblyAI model used for this transcript.
-- full_text         Complete transcript text. The numbered pieces are in
--                   transcript_segments.
-- mean_confidence   Average word-level confidence, 0 to 1.
-- speakers_swapped  TRUE when a grader has used "Swap speakers" because
--                   the examiner and student labels were reversed.
-- attempts          Number of transcription attempts, including retries.
-- claimed_at        When the worker last claimed the job. A job still
--                   'transcribing' long after this is claimed again
--                   (section 22).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transcripts (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id      BIGINT NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
    assemblyai_id      VARCHAR(100) UNIQUE,
    speech_model       VARCHAR(60) NOT NULL DEFAULT 'universal-3-pro',
    full_text          TEXT,
    mean_confidence    REAL CHECK (mean_confidence IS NULL OR mean_confidence BETWEEN 0 AND 1),
    speakers_swapped   BOOLEAN NOT NULL DEFAULT FALSE,
    attempts           INTEGER NOT NULL DEFAULT 0,
    claimed_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ
);

-- ---------------------------------------------------------------------
-- transcript_segments
-- The transcript split into numbered pieces, each with timing and a
-- speaker. Segments are the unit of evidence: AI suggestions cite segment
-- IDs, and clicking a segment seeks the video to start_ms.
--
-- segment_no          Order within the submission, starting at 1.
-- raw_speaker         Label returned by AssemblyAI (A, B, ...).
-- speaker             Mapped role: examiner, student, or unknown.
-- speaker_confidence  Confidence of the speaker label, 0 to 1.
--
-- submission_id is stored on each segment so that citations can be
-- restricted to segments of the same submission (see
-- ai_suggestion_citations).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transcript_segments (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id      BIGINT NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    segment_no         INTEGER NOT NULL CHECK (segment_no >= 1),
    start_ms           INTEGER NOT NULL CHECK (start_ms >= 0),
    end_ms             INTEGER NOT NULL,
    raw_speaker        VARCHAR(10) NOT NULL,
    speaker            VARCHAR(20) NOT NULL DEFAULT 'unknown'
                       CHECK (speaker IN ('examiner', 'student', 'unknown')),
    speaker_confidence REAL CHECK (speaker_confidence IS NULL OR speaker_confidence BETWEEN 0 AND 1),
    text               TEXT NOT NULL,
    CHECK (end_ms > start_ms),
    UNIQUE (submission_id, segment_no),
    UNIQUE (submission_id, id)
);


-- =====================================================================
-- 5. AI SUGGESTIONS AND CITATIONS
-- =====================================================================

-- ---------------------------------------------------------------------
-- ai_suggestions
-- A score suggested by the AI grading assistant for one criterion of one
-- submission. Suggestions are never final; a grader must accept or
-- override them in criterion_scores.
--
-- status          supported    all citations passed the citation checker
--                 unsupported  a citation failed; no score is shown
--                 failed       the AI call or JSON parsing failed
-- suggested_points  Empty unless status is 'supported'.
-- rationale       Short explanation of the suggested score.
-- model_name / prompt_version
--                 Which model and prompt produced the suggestion, so AI
--                 results can be compared across versions.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_suggestions (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id    BIGINT NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    criterion_id     BIGINT NOT NULL REFERENCES public.rubric_criteria(id) ON DELETE RESTRICT,
    suggested_points NUMERIC(5,2),
    rationale        TEXT,
    status           VARCHAR(20) NOT NULL
                     CHECK (status IN ('supported', 'unsupported', 'failed')),
    model_name       VARCHAR(120) NOT NULL,
    prompt_version   VARCHAR(40)  NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (status = 'supported' OR suggested_points IS NULL),
    UNIQUE (id, submission_id)
);

-- ---------------------------------------------------------------------
-- ai_suggestion_citations
-- The transcript segments an AI suggestion cites as evidence.
--
-- Both foreign keys include submission_id, so the database rejects any
-- citation of a segment that does not exist or that belongs to a
-- different submission. The rule that a cited segment must be spoken by
-- the student depends on speaker labels, which a grader can swap, so the
-- backend citation checker enforces that rule.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_suggestion_citations (
    suggestion_id BIGINT NOT NULL,
    submission_id BIGINT NOT NULL,
    segment_id    BIGINT NOT NULL,
    PRIMARY KEY (suggestion_id, segment_id),
    FOREIGN KEY (suggestion_id, submission_id)
        REFERENCES public.ai_suggestions (id, submission_id) ON DELETE CASCADE,
    FOREIGN KEY (submission_id, segment_id)
        REFERENCES public.transcript_segments (submission_id, id) ON DELETE CASCADE
);


-- =====================================================================
-- 6. GRADING
-- =====================================================================

-- ---------------------------------------------------------------------
-- criterion_scores
-- A grader's decision on one criterion of one submission. This is the
-- human grade; AI suggestions only feed into it.
--
-- decision          accepted    grader kept the AI suggestion
--                   overridden  grader entered a different score
--                   annotated   grader kept the score and added a comment
-- points            Must not exceed the criterion's max_points; the API
--                   enforces the upper bound.
-- ai_suggestion_id  The suggestion the grader started from, if any. Used
--                   to measure how often AI assistance is used.
--
-- One row per grader per criterion, so two graders can score the same
-- submission independently without overwriting each other.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.criterion_scores (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id    BIGINT NOT NULL REFERENCES public.submissions(id) ON DELETE RESTRICT,
    criterion_id     BIGINT NOT NULL REFERENCES public.rubric_criteria(id) ON DELETE RESTRICT,
    grader_id        UUID   NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    points           NUMERIC(5,2) NOT NULL CHECK (points >= 0),
    decision         VARCHAR(20) NOT NULL
                     CHECK (decision IN ('accepted', 'overridden', 'annotated')),
    comment          TEXT,
    ai_suggestion_id BIGINT REFERENCES public.ai_suggestions(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (submission_id, criterion_id, grader_id)
);

-- ---------------------------------------------------------------------
-- grader_intervals
-- Time ranges a grader marks on the video as their own evidence.
--
-- criterion_id  Optional link to the criterion the interval supports.
-- note          Optional grader note for the interval.
-- The end time must be after the start time.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.grader_intervals (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
    grader_id     UUID   NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    criterion_id  BIGINT REFERENCES public.rubric_criteria(id) ON DELETE SET NULL,
    start_ms      INTEGER NOT NULL CHECK (start_ms >= 0),
    end_ms        INTEGER NOT NULL,
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_ms > start_ms)
);

-- ---------------------------------------------------------------------
-- grade_approvals
-- The instructor's approval of final grades for an exam. Once an exam is
-- approved, its grades are locked, students can see their feedback, and
-- the Canvas CSV can be exported. Each exam is approved at most once.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.grade_approvals (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exam_id       BIGINT NOT NULL UNIQUE REFERENCES public.exams(id) ON DELETE RESTRICT,
    approved_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
    approved_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- =====================================================================
-- 7. AUDIT LOG
-- =====================================================================

-- ---------------------------------------------------------------------
-- audit_logs
-- Append-only record of every grading and administrative action, used
-- for fairness reviews and to measure grading effort.
--
-- action         Dotted event name, e.g. score.accepted, grades.approved.
-- target_type / target_id
--                The affected record. target_id is TEXT because targets
--                may have UUID or numeric IDs.
-- submission_id / criterion_id
--                Set for grading actions so reviews can filter directly.
-- old_value / new_value
--                State before and after the action, as JSON.
-- time_spent_ms  Time the grader spent on the action.
--
-- A trigger rejects every UPDATE and DELETE on this table.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    action        VARCHAR(80) NOT NULL,
    target_type   VARCHAR(80),
    target_id     TEXT,
    submission_id BIGINT REFERENCES public.submissions(id) ON DELETE SET NULL,
    criterion_id  BIGINT REFERENCES public.rubric_criteria(id) ON DELETE SET NULL,
    old_value     JSONB,
    new_value     JSONB,
    time_spent_ms INTEGER CHECK (time_spent_ms IS NULL OR time_spent_ms >= 0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Blocks any change to existing audit rows.
CREATE OR REPLACE FUNCTION public.block_audit_log_changes()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.block_audit_log_changes();


-- =====================================================================
-- 8. INDEXES
-- Support the most frequent lookups: a user's courses and exams, a
-- class's submissions by status, a submission's transcript and scores,
-- and audit history by grader.
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_enrollments_user         ON public.enrollments (user_id);
CREATE INDEX IF NOT EXISTS idx_exams_course             ON public.exams (course_id);
CREATE INDEX IF NOT EXISTS idx_exam_assignments_student ON public.exam_assignments (student_id);
CREATE INDEX IF NOT EXISTS idx_roster_invites_email     ON public.roster_invites (email) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_submissions_exam_status  ON public.submissions (exam_id, status);
CREATE INDEX IF NOT EXISTS idx_segments_submission      ON public.transcript_segments (submission_id, segment_no);
CREATE INDEX IF NOT EXISTS idx_scores_submission        ON public.criterion_scores (submission_id);
CREATE INDEX IF NOT EXISTS idx_scores_grader            ON public.criterion_scores (grader_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time         ON public.audit_logs (actor_user_id, created_at);


-- =====================================================================
-- 9. PROFILE CREATION AND ROSTER INVITES ON SIGNUP
-- When Supabase Auth creates an account, a trigger creates the matching
-- public.users row. Every new user starts as 'student'; only an admin can
-- assign an elevated role.
--
-- Pending roster invites for the account's email are claimed only once
-- the email is verified, so nobody can take another student's roster
-- place by signing up with that student's address. Accounts created
-- already verified (for example by the seed script) claim immediately.
--
-- SECURITY DEFINER lets these functions write to public tables on behalf
-- of the auth system. search_path is set to empty so a function cannot be
-- redirected to a malicious object with the same name.
-- =====================================================================

-- Converts every pending invite for an email into an exam roster entry.
-- Enrollment in the course follows from trg_enroll_rostered_student.
CREATE OR REPLACE FUNCTION public.claim_roster_invites(p_user_id UUID, p_email TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.exam_assignments (exam_id, student_id, assigned_by)
    SELECT i.exam_id, p_user_id, i.invited_by
    FROM public.roster_invites i
    WHERE i.email = lower(p_email) AND i.status = 'pending'
    ON CONFLICT (exam_id, student_id) DO NOTHING;

    UPDATE public.roster_invites
    SET status = 'claimed', claimed_by = p_user_id, claimed_at = now()
    WHERE email = lower(p_email) AND status = 'pending';
END;
$$;

-- Supabase exposes public functions through its REST API. Only the
-- triggers below may call this one; otherwise a user could claim invites
-- for an email they do not own.
REVOKE EXECUTE ON FUNCTION public.claim_roster_invites(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.claim_roster_invites(UUID, TEXT) FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.users (id, email, full_name, role)
    VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data ->> 'full_name', 'student');

    IF NEW.email_confirmed_at IS NOT NULL THEN
        PERFORM public.claim_roster_invites(NEW.id, NEW.email);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Claims pending invites when a user verifies their email.
CREATE OR REPLACE FUNCTION public.handle_user_email_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM public.claim_roster_invites(NEW.id, NEW.email);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
    AFTER UPDATE OF email_confirmed_at ON auth.users
    FOR EACH ROW
    WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
    EXECUTE FUNCTION public.handle_user_email_confirmed();


-- =====================================================================
-- 10. ROW LEVEL SECURITY
-- Supabase exposes the public schema through its REST API, so every table
-- has RLS enabled. A table with RLS enabled and no policy denies all
-- access to the anon and authenticated roles.
--
-- The FastAPI backend connects with the service role key, which bypasses
-- RLS; the backend's own authorization checks apply there. The policies
-- below limit what a logged-in user can read directly. Tables without a
-- policy remain deny-all until one is added.
-- =====================================================================
ALTER TABLE public.users                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubric_criteria         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubric_levels           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_documents          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_assignments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_graders            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roster_invites          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_graders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcripts             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcript_segments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_suggestions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_suggestion_citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.criterion_scores        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grader_intervals        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grade_approvals         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs              ENABLE ROW LEVEL SECURITY;

-- A user can read only their own profile.
DROP POLICY IF EXISTS users_select_self ON public.users;
CREATE POLICY users_select_self ON public.users
    FOR SELECT TO authenticated
    USING (id = auth.uid());

-- A user can read only their own enrollment rows.
DROP POLICY IF EXISTS enrollments_select_self ON public.enrollments;
CREATE POLICY enrollments_select_self ON public.enrollments
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());

-- A user can read a course only if they are enrolled in it.
DROP POLICY IF EXISTS courses_select_enrolled ON public.courses;
CREATE POLICY courses_select_enrolled ON public.courses
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.course_id = courses.id AND e.user_id = auth.uid()
    ));

-- TAs and instructors can read every exam in their courses.
-- Students can read an exam only if it is published and they are an
-- active member of its roster.
DROP POLICY IF EXISTS exams_select_visible ON public.exams;
CREATE POLICY exams_select_visible ON public.exams
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.enrollments e
            WHERE e.course_id = exams.course_id
              AND e.user_id = auth.uid()
              AND e.course_role IN ('ta', 'instructor')
        )
        OR (
            exams.is_published
            AND EXISTS (
                SELECT 1 FROM public.exam_assignments a
                WHERE a.exam_id = exams.id
                  AND a.student_id = auth.uid()
                  AND a.status = 'active'
            )
        )
    );

-- A student can read their own roster rows.
DROP POLICY IF EXISTS exam_assignments_select_self ON public.exam_assignments;
CREATE POLICY exam_assignments_select_self ON public.exam_assignments
    FOR SELECT TO authenticated
    USING (student_id = auth.uid());


-- =====================================================================
-- 11. CATALOG DOCUMENTATION
-- Stores a short description of each table in the database itself, so it
-- appears in the Supabase dashboard and in tools such as psql (\d+).
-- =====================================================================
COMMENT ON TABLE public.users                   IS 'Application profile for each Supabase Auth user; account role (student, instructor, admin) mirrors the app_metadata role claim';
COMMENT ON TABLE public.courses                 IS 'Course sections that own exams and rosters';
COMMENT ON TABLE public.enrollments             IS 'Course membership with the user''s role in that course; TA exists only here';
COMMENT ON TABLE public.exams                   IS 'Oral exams created by instructors';
COMMENT ON TABLE public.questions               IS 'Numbered exam questions with optional sample answers';
COMMENT ON TABLE public.rubric_criteria         IS 'Grading criteria for an exam, each with a maximum point value';
COMMENT ON TABLE public.rubric_levels           IS 'Named score levels within a rubric criterion';
COMMENT ON TABLE public.exam_documents          IS 'Files attached to an exam, stored in R2 by object key';
COMMENT ON TABLE public.exam_assignments        IS 'Exam roster; removing a student changes status and preserves submissions';
COMMENT ON TABLE public.exam_graders            IS 'Graders responsible for an exam';
COMMENT ON TABLE public.roster_invites          IS 'Roster entries for students without an account; claimed when they sign up and verify their email';
COMMENT ON TABLE public.submissions             IS 'Student video and report submissions stored in R2, with processing status';
COMMENT ON TABLE public.submission_graders      IS 'Grader assigned to each submission, including second graders';
COMMENT ON TABLE public.transcripts             IS 'AssemblyAI transcription job and result for a submission';
COMMENT ON TABLE public.transcript_segments     IS 'Numbered transcript segments with timing and speaker labels';
COMMENT ON TABLE public.ai_suggestions          IS 'AI-suggested scores per criterion; never final until a grader acts';
COMMENT ON TABLE public.ai_suggestion_citations IS 'Transcript segments cited by an AI suggestion, restricted to the same submission';
COMMENT ON TABLE public.criterion_scores        IS 'Grader decisions per criterion, one row per grader';
COMMENT ON TABLE public.grader_intervals        IS 'Video time ranges marked by graders as evidence';
COMMENT ON TABLE public.grade_approvals         IS 'Instructor approval that locks an exam''s grades and enables export';
COMMENT ON TABLE public.audit_logs              IS 'Append-only audit trail of grading and administrative actions';


-- =====================================================================
-- 12. SERVER-ONLY EXAM FUNCTIONS
-- Exam settings and permission-filtered exam reads for the backend.
--
-- These functions add no columns and do not broaden browser RLS. Only
-- service_role may execute them; the trusted backend must derive
-- p_actor_id from verified Supabase Auth, never from a request body.
--
-- Settings + exam_graders are saved by one PostgreSQL statement/transaction.
-- Keep these reads VOLATILE (the default), so the save function's final read
-- sees its own changes rather than a STABLE function's earlier snapshot.
-- =====================================================================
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

-- ---------------------------------------------------------------------
-- Exam roster (tasks 7.3, 7.4; docs/api/student-list-contract.md).
-- Same access rule as the settings functions: course role 'instructor'.
-- ---------------------------------------------------------------------

-- Which of these lowercase emails belong to accounts that verified their
-- email. SECURITY DEFINER because service_role cannot read auth.users;
-- service_role-only so no caller can probe whether an email is verified.
CREATE OR REPLACE FUNCTION public.viva_verified_accounts(p_emails text[])
RETURNS TABLE (email text, user_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT lower(u.email), u.id
    FROM public.users AS u
    JOIN auth.users AS a ON a.id = u.id
    WHERE lower(u.email) = ANY(p_emails)
      AND a.email_confirmed_at IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_verified_accounts(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_verified_accounts(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_roster_read(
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
    v_roster jsonb;
    v_revision text;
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

    -- The revision covers exactly the listed entries and statuses.
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'email', r.email, 'full_name', r.full_name, 'status', r.status
           ) ORDER BY r.email, r.status), '[]'::jsonb),
           md5(COALESCE(string_agg(r.email || ':' || r.status, ',' ORDER BY r.email, r.status), ''))
    INTO v_roster, v_revision
    FROM (
        SELECT lower(u.email) AS email, u.full_name, 'active' AS status
        FROM public.exam_assignments AS a
        JOIN public.users AS u ON u.id = a.student_id
        WHERE a.exam_id = p_exam_id AND a.status = 'active'
        UNION ALL
        SELECT i.email, NULL, 'invited'
        FROM public.roster_invites AS i
        WHERE i.exam_id = p_exam_id AND i.status = 'pending'
    ) AS r;
    RETURN jsonb_build_object('exam_id', v_exam.id::text, 'revision', v_revision, 'roster', v_roster);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_roster_read(bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_roster_read(bigint, uuid) TO service_role;

-- Adds (POST and PUT) and removes (PUT) roster entries in one transaction.
-- PUT (revision given): any invalid entry returns {"errors": [...]} and writes nothing.
-- POST (NULL revision): writes the valid entries and returns the rest in "rejected".
CREATE OR REPLACE FUNCTION public.viva_roster_write(
    p_exam_id bigint,
    p_actor_id uuid,
    p_add text[],
    p_remove text[],
    p_expected_revision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_exam public.exams%ROWTYPE;
    v_active boolean;
    v_errors jsonb;
    v_verified jsonb;
    v_email text;
    v_user uuid;
    v_n integer;
    v_m integer;
    v_added integer := 0;
    v_removed integer := 0;
    v_invited integer := 0;
    v_skipped integer := 0;
BEGIN
    -- Same locks as viva_exam_settings_save; the exam row serializes roster writes.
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
    -- POST passes NULL; PUT must name the roster it was based on.
    IF p_expected_revision IS NOT NULL
       AND p_expected_revision IS DISTINCT FROM public.viva_roster_read(p_exam_id, p_actor_id) ->> 'revision' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Roster changed; reload before saving';
    END IF;

    -- One code per entry, first match wins; idx is zero-based, add entries first.
    WITH entries AS (
        SELECT t.ord - 1 AS idx, 'add' AS list, lower(btrim(t.e, E' \t\r\n')) AS email
        FROM unnest(COALESCE(p_add, '{}'::text[])) WITH ORDINALITY AS t(e, ord)
        UNION ALL
        SELECT cardinality(COALESCE(p_add, '{}'::text[])) + t.ord - 1, 'remove', lower(btrim(t.e, E' \t\r\n'))
        FROM unnest(COALESCE(p_remove, '{}'::text[])) WITH ORDINALITY AS t(e, ord)
    )
    SELECT jsonb_agg(jsonb_build_object('index', c.idx, 'code', c.code) ORDER BY c.idx)
    INTO v_errors
    FROM (
        SELECT n.idx, CASE
            WHEN n.email IS NULL OR length(n.email) > 255 OR n.email !~ '^[^@\s]+@vt\.edu$'
                THEN 'invalid_email'
            WHEN EXISTS (SELECT 1 FROM entries AS d WHERE d.list = n.list AND d.email = n.email AND d.idx < n.idx)
                THEN 'duplicate_email'
            WHEN EXISTS (SELECT 1 FROM entries AS d WHERE d.list <> n.list AND d.email = n.email)
                THEN 'conflicting_entry'
            WHEN n.list = 'add' AND EXISTS (
                SELECT 1
                FROM public.users AS u
                JOIN public.enrollments AS en ON en.user_id = u.id
                WHERE lower(u.email) = n.email
                  AND en.course_id = v_exam.course_id
                  AND en.course_role IN ('ta', 'instructor'))
                THEN 'ineligible_student'
        END AS code
        FROM entries AS n
    ) AS c
    WHERE c.code IS NOT NULL;
    -- PUT (revision given) is all-or-nothing; POST (NULL) saves the valid entries and lists the rest.
    IF v_errors IS NOT NULL AND p_expected_revision IS NOT NULL THEN
        RETURN jsonb_build_object('errors', v_errors);
    END IF;
    v_errors := COALESCE(v_errors, '[]'::jsonb);

    SELECT jsonb_object_agg(va.email, va.user_id)
    INTO v_verified
    FROM public.viva_verified_accounts(
        ARRAY(SELECT lower(btrim(e, E' \t\r\n')) FROM unnest(COALESCE(p_add, '{}'::text[])) AS t(e))
    ) AS va;

    FOR v_email IN SELECT lower(btrim(e, E' \t\r\n')) FROM unnest(COALESCE(p_add, '{}'::text[])) WITH ORDINALITY AS t(e, ord)
                   WHERE NOT v_errors @> jsonb_build_array(jsonb_build_object('index', t.ord - 1)) LOOP
        v_user := (v_verified ->> v_email)::uuid;
        IF v_user IS NOT NULL THEN
            -- trg_enroll_rostered_student enrolls the student on insert or reactivation.
            INSERT INTO public.exam_assignments (exam_id, student_id, assigned_by)
            VALUES (p_exam_id, v_user, p_actor_id)
            ON CONFLICT (exam_id, student_id) DO UPDATE SET status = 'active'
            WHERE public.exam_assignments.status = 'removed';
            GET DIAGNOSTICS v_n = ROW_COUNT;
            IF v_n > 0 THEN v_added := v_added + 1; ELSE v_skipped := v_skipped + 1; END IF;
            -- Repairs an invite missed when upload and verification raced.
            UPDATE public.roster_invites
            SET status = 'claimed', claimed_by = v_user, claimed_at = now()
            WHERE exam_id = p_exam_id AND email = v_email AND status = 'pending';
        ELSE
            INSERT INTO public.roster_invites (exam_id, email, invited_by)
            VALUES (p_exam_id, v_email, p_actor_id)
            ON CONFLICT (exam_id, email) WHERE status = 'pending' DO NOTHING;
            GET DIAGNOSTICS v_n = ROW_COUNT;
            IF v_n > 0 THEN v_invited := v_invited + 1; ELSE v_skipped := v_skipped + 1; END IF;
        END IF;
    END LOOP;

    -- Rows are kept as removed/cancelled; submissions and grades are untouched.
    FOR v_email IN SELECT lower(btrim(e, E' \t\r\n')) FROM unnest(COALESCE(p_remove, '{}'::text[])) WITH ORDINALITY AS t(e, ord)
                   WHERE NOT v_errors @> jsonb_build_array(jsonb_build_object('index', cardinality(COALESCE(p_add, '{}'::text[])) + t.ord - 1)) LOOP
        UPDATE public.exam_assignments AS a
        SET status = 'removed'
        FROM public.users AS u
        WHERE a.exam_id = p_exam_id AND a.status = 'active'
          AND a.student_id = u.id AND lower(u.email) = v_email;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        UPDATE public.roster_invites
        SET status = 'cancelled'
        WHERE exam_id = p_exam_id AND email = v_email AND status = 'pending';
        GET DIAGNOSTICS v_m = ROW_COUNT;
        IF v_n + v_m > 0 THEN v_removed := v_removed + 1; ELSE v_skipped := v_skipped + 1; END IF;
    END LOOP;

    RETURN public.viva_roster_read(p_exam_id, p_actor_id)
        || jsonb_build_object('added', v_added, 'invited', v_invited, 'removed', v_removed, 'skipped', v_skipped)
        || CASE WHEN p_expected_revision IS NULL THEN jsonb_build_object('rejected', v_errors) ELSE '{}'::jsonb END;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_roster_write(bigint, uuid, text[], text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_roster_write(bigint, uuid, text[], text[], text) TO service_role;

-- Make the new function signatures visible to PostgREST after commit.
NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 13. SERVER-ONLY STUDENT EXAM LIST
-- The exams a student may take, for GET /Exams.
--
-- An exam is listed only when all of these hold:
--   * the caller's account exists and is active (otherwise PT401);
--   * the exam is published;
--   * the caller has an active row on the exam's roster (exam_assignments);
--   * the caller is enrolled in the exam's course with course_role
--     'student'. A TA in that course is not listed, even if rostered.
-- Removed roster rows, unpublished exams, and other courses never appear.
-- Past-due exams stay listed; deadlines are enforced by the upload
-- endpoints, not by this list. No matching exams is an empty list, not an
-- error.
--
-- Each exam carries only the caller's active submission (the one with
-- is_active = TRUE, at most one by uq_one_active_submission), or null.
--
-- Order: soonest due_at first, exams without a deadline last. Exams with
-- the same deadline (or none) are ordered by created_at, oldest first, then
-- by exam ID for exams created in the same transaction.
--
-- Index use: idx_exam_assignments_student finds the caller's roster rows;
-- exams, enrollments (course_id, user_id) and uq_one_active_submission are
-- unique lookups. No new index is needed.
--
-- Like section 12, only service_role may execute it. The backend passes
-- p_actor_id from the verified token and checks the student account role
-- before calling.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_student_exams_list(
    p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exams jsonb;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'exam_id', e.id::text,
        'course_id', e.course_id::text,
        'title', e.title,
        'due_at', to_char(e.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'is_published', e.is_published,
        'submission', CASE WHEN s.id IS NULL THEN NULL
                           ELSE jsonb_build_object('submission_id', s.id::text, 'status', s.status)
                      END
    ) ORDER BY e.due_at ASC NULLS LAST, e.created_at ASC, e.id ASC), '[]'::jsonb)
    INTO v_exams
    FROM public.exam_assignments AS a
    JOIN public.exams AS e
      ON e.id = a.exam_id
    JOIN public.enrollments AS en
      ON en.course_id = e.course_id
     AND en.user_id = a.student_id
     AND en.course_role = 'student'
    LEFT JOIN public.submissions AS s
      ON s.exam_id = a.exam_id
     AND s.student_id = a.student_id
     AND s.is_active
    WHERE a.student_id = p_actor_id
      AND a.status = 'active'
      AND e.is_published;

    RETURN jsonb_build_object('student_id', p_actor_id::text, 'exams', v_exams);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_student_exams_list(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_student_exams_list(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 14. SERVER-ONLY EXAM CREATION
-- POST /UploadAssignment: create a draft exam with its questions and
-- rubric (contract: docs/api/upload-assignment-contract.md).
--
-- p_exam is the request body after the backend has validated and
-- normalized it (trimmed text, blank optional text as null, points as
-- decimal strings). The function still checks the caller and repeats the
-- rules that protect data integrity:
--   * caller active (PT401), course exists (PT404), caller is an
--     instructor in the course (PT403);
--   * question numbers and criterion positions are 1..n in array order,
--     each criterion has at least one level, and no level is worth more
--     than its criterion's max_points (PT422).
-- The rubric may be empty: an exam can be created without criteria and
-- get its rubric later. allow_multiple_attempts defaults to true.
-- Everything runs in the caller's single statement, so a failure in any
-- insert saves nothing.
--
-- The exam is always created unpublished, with no due date and no
-- graders; those are set through viva_exam_settings_save. One audit row
-- (exam.created) records a summary, not the exam text.
--
-- Returns the saved exam: IDs and points as strings, questions by number,
-- criteria by position, levels by points from highest to lowest.
-- =====================================================================
-- Shared by viva_exam_create and viva_exam_update (section 15). They do
-- no permission checks of their own, so callers must check first; like
-- every function here they are service_role only.

-- PT422 unless p_questions is a non-empty array numbered 1..n and
-- p_rubric is an array whose criteria are numbered 1..n, each with at
-- least one level, and no level worth more than its criterion. A NULL
-- argument is not checked (update: that part is not changing).
CREATE OR REPLACE FUNCTION public.viva_exam_check_content(p_questions jsonb, p_rubric jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF p_questions IS NOT NULL AND (
        jsonb_typeof(p_questions) IS DISTINCT FROM 'array'
        OR jsonb_array_length(p_questions) = 0
        OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(p_questions) WITH ORDINALITY AS q(item, n)
            WHERE (q.item ->> 'question_number')::integer IS DISTINCT FROM q.n
        )
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid question numbering or rubric';
    END IF;
    IF p_rubric IS NOT NULL AND (
        jsonb_typeof(p_rubric) IS DISTINCT FROM 'array'
        OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(p_rubric) WITH ORDINALITY AS r(item, n)
            WHERE (r.item ->> 'position')::integer IS DISTINCT FROM r.n
               OR jsonb_typeof(r.item -> 'levels') IS DISTINCT FROM 'array'
               OR jsonb_array_length(r.item -> 'levels') = 0
               OR EXISTS (
                   SELECT 1 FROM jsonb_array_elements(r.item -> 'levels') AS l(item)
                   WHERE (l.item ->> 'points')::numeric(5,2) > (r.item ->> 'max_points')::numeric(5,2)
               )
        )
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid question numbering or rubric';
    END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_check_content(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_check_content(jsonb, jsonb) TO service_role;

-- Replace all of an exam's questions with p_questions (already checked).
CREATE OR REPLACE FUNCTION public.viva_exam_replace_questions(p_exam_id bigint, p_questions jsonb)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
    DELETE FROM public.questions WHERE exam_id = p_exam_id;
    INSERT INTO public.questions (exam_id, question_number, prompt, sample_answer)
    SELECT p_exam_id, (q.item ->> 'question_number')::integer, q.item ->> 'prompt', q.item ->> 'sample_answer'
    FROM jsonb_array_elements(p_questions) AS q(item);
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_replace_questions(bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_replace_questions(bigint, jsonb) TO service_role;

-- Replace an exam's whole rubric with p_rubric (already checked). Deleting
-- criteria cascades to their levels; criteria with scores or AI
-- suggestions cannot be deleted (ON DELETE RESTRICT), so callers must not
-- replace the rubric of an exam that has submissions.
CREATE OR REPLACE FUNCTION public.viva_exam_replace_rubric(p_exam_id bigint, p_rubric jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_criterion record;
    v_criterion_id bigint;
BEGIN
    DELETE FROM public.rubric_criteria WHERE exam_id = p_exam_id;
    FOR v_criterion IN
        SELECT r.item FROM jsonb_array_elements(p_rubric) AS r(item)
    LOOP
        INSERT INTO public.rubric_criteria (exam_id, position, name, description, max_points)
        VALUES (
            p_exam_id,
            (v_criterion.item ->> 'position')::integer,
            v_criterion.item ->> 'name',
            v_criterion.item ->> 'description',
            (v_criterion.item ->> 'max_points')::numeric(5,2)
        )
        RETURNING id INTO v_criterion_id;

        INSERT INTO public.rubric_levels (criterion_id, label, points, description)
        SELECT v_criterion_id, l.item ->> 'label', (l.item ->> 'points')::numeric(5,2), l.item ->> 'description'
        FROM jsonb_array_elements(v_criterion.item -> 'levels') AS l(item);
    END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_replace_rubric(bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_replace_rubric(bigint, jsonb) TO service_role;

-- The saved exam as returned by create, update and the read for editing:
-- IDs and points as strings, questions by number, criteria by position,
-- levels by points from highest to lowest. content_locked is true once the
-- exam has any submission (questions and rubric can no longer change).
-- VOLATILE (the default) so it sees the caller's own writes.
CREATE OR REPLACE FUNCTION public.viva_exam_content(p_exam_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'exam_id', e.id::text,
        'course_id', e.course_id::text,
        'title', e.title,
        'instructions', e.instructions,
        'allow_multiple_attempts', e.allow_multiple_attempts,
        'is_published', e.is_published,
        'due_at', to_char(e.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'total_points', (SELECT COALESCE(sum(c.max_points), 0)::numeric(7,2) FROM public.rubric_criteria AS c WHERE c.exam_id = e.id)::text,
        'created_at', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'updated_at', to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'content_locked', EXISTS (SELECT 1 FROM public.submissions AS s WHERE s.exam_id = e.id),
        'questions', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'question_id', q.id::text,
                'question_number', q.question_number,
                'prompt', q.prompt,
                'sample_answer', q.sample_answer
            ) ORDER BY q.question_number), '[]'::jsonb)
            FROM public.questions AS q WHERE q.exam_id = e.id
        ),
        'rubric', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'criterion_id', c.id::text,
                'position', c.position,
                'name', c.name,
                'description', c.description,
                'max_points', c.max_points::text,
                'levels', (
                    SELECT jsonb_agg(jsonb_build_object(
                        'level_id', l.id::text,
                        'label', l.label,
                        'points', l.points::text,
                        'description', l.description
                    ) ORDER BY l.points DESC, l.id)
                    FROM public.rubric_levels AS l WHERE l.criterion_id = c.id
                )
            ) ORDER BY c.position), '[]'::jsonb)
            FROM public.rubric_criteria AS c WHERE c.exam_id = e.id
        )
    )
    FROM public.exams AS e
    WHERE e.id = p_exam_id;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_content(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_content(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_exam_create(
    p_actor_id uuid,
    p_exam jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_course_id bigint;
    v_exam_id bigint;
    v_result jsonb;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id
    FOR SHARE;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;

    IF jsonb_typeof(p_exam) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_exam -> 'questions') IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_exam -> 'rubric') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_exam -> 'questions') = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'An exam needs questions and a rubric array';
    END IF;
    v_course_id := (p_exam ->> 'course_id')::bigint;

    PERFORM 1 FROM public.courses AS c WHERE c.id = v_course_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Course not found';
    END IF;
    PERFORM 1
    FROM public.enrollments AS en
    WHERE en.course_id = v_course_id
      AND en.user_id = p_actor_id
      AND en.course_role = 'instructor'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Instructor access to this course is required';
    END IF;

    PERFORM public.viva_exam_check_content(p_exam -> 'questions', p_exam -> 'rubric');

    INSERT INTO public.exams (course_id, title, instructions, allow_multiple_attempts, created_by)
    VALUES (
        v_course_id,
        p_exam ->> 'title',
        p_exam ->> 'instructions',
        COALESCE((p_exam ->> 'allow_multiple_attempts')::boolean, true),
        p_actor_id
    )
    RETURNING id INTO v_exam_id;

    PERFORM public.viva_exam_replace_questions(v_exam_id, p_exam -> 'questions');
    PERFORM public.viva_exam_replace_rubric(v_exam_id, p_exam -> 'rubric');
    v_result := public.viva_exam_content(v_exam_id);

    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, new_value)
    VALUES (
        p_actor_id, 'exam.created', 'exam', v_exam_id::text,
        jsonb_build_object(
            'course_id', v_result ->> 'course_id',
            'title', v_result ->> 'title',
            'question_count', jsonb_array_length(v_result -> 'questions'),
            'criterion_count', jsonb_array_length(v_result -> 'rubric'),
            'total_points', v_result ->> 'total_points'
        )
    );

    RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_create(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_create(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 15. SERVER-ONLY EXAM UPDATE
-- PUT /UpdateAssignment: change a saved exam's content
-- (contract: docs/api/upload-assignment-contract.md, section 10).
--
-- p_changes holds only the fields being changed, already validated and
-- normalized by the backend: any of title, instructions,
-- allow_multiple_attempts, questions, rubric. A field that is present
-- replaces the stored value; questions and rubric are replaced as a whole.
-- course_id, publication, due date and graders never change here.
--
-- Checks, in order: caller active (PT401), exam exists (PT404), caller is
-- an instructor in the exam's course (PT403), p_expected_updated_at is the
-- exam's current updated_at (PT409, someone saved in between), the changes
-- are valid (PT422), and questions or rubric are not changing on an exam
-- that has any submission (PT423: students answered these questions, and
-- graded criteria cannot be deleted). Title, instructions and
-- allow_multiple_attempts stay editable after submissions.
--
-- Replaced questions and criteria get new IDs. updated_at always moves
-- forward, so the next settings save or update needs the returned value.
-- One audit row (exam.updated) lists the changed fields, not their text.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_exam_update(
    p_actor_id uuid,
    p_exam_id bigint,
    p_expected_updated_at timestamptz,
    p_changes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_changed text[];
    v_result jsonb;
BEGIN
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
    IF p_expected_updated_at IS NULL OR v_exam.updated_at IS DISTINCT FROM p_expected_updated_at THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Exam changed; reload before saving';
    END IF;

    IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Changes must be an object';
    END IF;
    SELECT array_agg(k ORDER BY k) INTO v_changed FROM jsonb_object_keys(p_changes) AS k;
    IF v_changed IS NULL
       OR NOT v_changed <@ ARRAY['allow_multiple_attempts', 'instructions', 'questions', 'rubric', 'title']
       OR (p_changes ? 'title' AND jsonb_typeof(p_changes -> 'title') IS DISTINCT FROM 'string')
       OR (p_changes ? 'allow_multiple_attempts' AND jsonb_typeof(p_changes -> 'allow_multiple_attempts') IS DISTINCT FROM 'boolean') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Change at least one editable field';
    END IF;
    PERFORM public.viva_exam_check_content(p_changes -> 'questions', p_changes -> 'rubric');

    IF (p_changes ? 'questions' OR p_changes ? 'rubric')
       AND EXISTS (SELECT 1 FROM public.submissions AS s WHERE s.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT423', MESSAGE = 'Questions and rubric are locked after the first submission';
    END IF;

    UPDATE public.exams
    SET title = CASE WHEN p_changes ? 'title' THEN p_changes ->> 'title' ELSE title END,
        instructions = CASE WHEN p_changes ? 'instructions' THEN p_changes ->> 'instructions' ELSE instructions END,
        allow_multiple_attempts = CASE WHEN p_changes ? 'allow_multiple_attempts'
                                       THEN (p_changes ->> 'allow_multiple_attempts')::boolean
                                       ELSE allow_multiple_attempts END,
        updated_at = GREATEST(clock_timestamp(), v_exam.updated_at + interval '1 microsecond')
    WHERE id = p_exam_id;
    IF p_changes ? 'questions' THEN
        PERFORM public.viva_exam_replace_questions(p_exam_id, p_changes -> 'questions');
    END IF;
    IF p_changes ? 'rubric' THEN
        PERFORM public.viva_exam_replace_rubric(p_exam_id, p_changes -> 'rubric');
    END IF;
    v_result := public.viva_exam_content(p_exam_id);

    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, new_value)
    VALUES (
        p_actor_id, 'exam.updated', 'exam', p_exam_id::text,
        jsonb_build_object(
            'changed', to_jsonb(v_changed),
            'question_count', jsonb_array_length(v_result -> 'questions'),
            'criterion_count', jsonb_array_length(v_result -> 'rubric'),
            'total_points', v_result ->> 'total_points'
        )
    );

    RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_update(uuid, bigint, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_update(uuid, bigint, timestamptz, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 16. SERVER-ONLY EXAM READ FOR EDITING
-- GET /exams/{exam_id}/content: the whole saved exam, so the Exam Builder
-- can open it for editing (contract: docs/api/upload-assignment-contract.md,
-- section 11). Same JSON as create and update, including content_locked
-- and updated_at, which the next PUT /UpdateAssignment needs.
--
-- Only instructors of the exam's course may read it: the content includes
-- sample answers, which students must never see. Checks, in order: caller
-- active (PT401), exam exists (PT404), caller is an instructor in the
-- exam's course (PT403).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_exam_read_content(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_course_id bigint;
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
    SELECT e.course_id INTO v_course_id
    FROM public.exams AS e
    WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    PERFORM 1
    FROM public.enrollments AS en
    WHERE en.course_id = v_course_id
      AND en.user_id = p_actor_id
      AND en.course_role = 'instructor';
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Instructor access to this course is required';
    END IF;
    RETURN public.viva_exam_content(p_exam_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_read_content(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_read_content(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 17. SERVER-ONLY UPLOAD ELIGIBILITY
-- =====================================================================
-- Backs POST /UploadUrl (task 9.3, docs/api/upload-contract.md section 5
-- step 3 and section 6 step 3). It only reads: the backend turns these
-- facts into the contract's error codes in contract order. A missing exam
-- returns {"exam_found": false} and nothing else.
--
-- closed uses now(), the transaction start time; a due_at equal to it is
-- closed. has_submission counts every submission row, active or not, for
-- the single-attempt rule.
--
-- Like section 12, only service_role may execute it. The backend passes
-- p_actor_id from the verified token and checks the student account role
-- before calling.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_upload_eligibility(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('exam_found', false);
    END IF;

    RETURN jsonb_build_object(
        'exam_found', true,
        'course_student', EXISTS (
            SELECT 1 FROM public.enrollments AS en
            WHERE en.course_id = v_exam.course_id
              AND en.user_id = p_actor_id
              AND en.course_role = 'student'),
        'rostered', EXISTS (
            SELECT 1 FROM public.exam_assignments AS a
            WHERE a.exam_id = p_exam_id
              AND a.student_id = p_actor_id
              AND a.status = 'active'),
        'published', v_exam.is_published,
        'closed', v_exam.due_at IS NOT NULL AND v_exam.due_at <= now(),
        'has_submission', EXISTS (
            SELECT 1 FROM public.submissions AS s
            WHERE s.exam_id = p_exam_id
              AND s.student_id = p_actor_id),
        'allow_multiple_attempts', v_exam.allow_multiple_attempts
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_upload_eligibility(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_upload_eligibility(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 18. SERVER-ONLY SUBMISSION READS
-- GET /ClassSubmissions and GET /IndividualSubmission (task 11.1,
-- contract: docs/api/submissions-contract.md).
--
-- Who may read (decisions of 2026-11-04):
--   * an instructor of the exam's course;
--   * a TA of that course listed in exam_graders for the exam. The course
--     role is checked on every call, so removing it ends access even if
--     the exam_graders row remains. Grading routes will check
--     submission_graders; reading does not;
--   * one submission only: its own student, with course_role 'student' in
--     the course. Students may open their earlier, inactive attempts.
-- Only work by actively rostered students is readable, by staff and owner
-- alike: removing a student from the roster hides their submissions from
-- the class list and from single reads (PT403); re-adding restores them.
-- Admins get no access by account role alone; they need an enrollment.
-- Checks stop at the first failure: caller active (PT401), valid
-- arguments (PT422), record exists (PT404, for every caller), permission
-- (PT403).
--
-- Neither function returns scores or final_comment. viva_submission_read
-- returns the R2 object keys under "storage" so the backend can sign view
-- links; the backend strips them before responding.
--
-- The class list has one row per actively rostered student, with their
-- active submission or null, read in one statement so the roster and the
-- submissions always agree. Pending invites (no account yet, so no
-- submission) are only counted, never listed: graders never see the
-- emails of people who have not signed up. Counts cover the whole exam,
-- not the page. Pages are ordered by (student email, student ID), compared
-- with the "C" collation so the order is the same on every database; the
-- backend wraps next_after in an opaque cursor.
--
-- Index use: exam_assignments (exam_id, student_id) and
-- uq_one_active_submission (exam_id, student_id) WHERE is_active serve the
-- class list; users, enrollments (course_id, user_id), exam_graders and
-- roster_invites (uq_roster_invites_pending) are key lookups.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_submission_fields(
    p_submission public.submissions
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'submission_id', (p_submission).id::text,
        'status', (p_submission).status,
        'error_message', (p_submission).error_message,
        'uploaded_at', to_char((p_submission).uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'duration_ms', (p_submission).duration_ms,
        'has_report', (p_submission).report_r2_key IS NOT NULL
    );
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_fields(public.submissions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_fields(public.submissions) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_submission_student(
    p_student public.users
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'student_id', (p_student).id::text,
        'email', (p_student).email,
        'full_name', (p_student).full_name
    );
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_student(public.users) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_student(public.users) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_submission_summary(
    p_submission public.submissions,
    p_student public.users
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT public.viva_submission_fields(p_submission)
        || jsonb_build_object('student', public.viva_submission_student(p_student));
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_summary(public.submissions, public.users) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_summary(public.submissions, public.users) TO service_role;

-- True for an instructor of the course, or a TA of the course listed in
-- exam_graders for the exam.
CREATE OR REPLACE FUNCTION public.viva_submission_staff_access(
    p_actor_id uuid,
    p_exam_id bigint,
    p_course_id bigint
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.enrollments AS en
        WHERE en.course_id = p_course_id
          AND en.user_id = p_actor_id
          AND (en.course_role = 'instructor'
               OR (en.course_role = 'ta' AND EXISTS (
                       SELECT 1 FROM public.exam_graders AS g
                       WHERE g.exam_id = p_exam_id AND g.grader_id = p_actor_id)))
    );
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_staff_access(uuid, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_staff_access(uuid, bigint, bigint) TO service_role;

-- GET /ClassSubmissions: one page of the exam's actively rostered students,
-- each with their active submission or null, plus whole-exam counts.
-- p_after_email and p_after_student_id come from the previous page's
-- next_after, both or neither. The earlier signature (paging by submission)
-- is dropped so rerunning this section leaves one function.
DROP FUNCTION IF EXISTS public.viva_class_submissions_list(uuid, bigint, integer, text, bigint);
CREATE OR REPLACE FUNCTION public.viva_class_submissions_list(
    p_actor_id uuid,
    p_exam_id bigint,
    p_limit integer DEFAULT 100,
    p_after_email text DEFAULT NULL,
    p_after_student_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_course_id bigint;
    v_items jsonb := '[]'::jsonb;
    v_count integer := 0;
    v_last_email text;
    v_last_id uuid;
    v_more boolean := false;
    v_counts jsonb;
    v_row record;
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
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Limit must be between 1 and 100';
    END IF;
    IF (p_after_email IS NULL) <> (p_after_student_id IS NULL) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid page cursor';
    END IF;

    SELECT e.course_id INTO v_course_id
    FROM public.exams AS e
    WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    IF NOT public.viva_submission_staff_access(p_actor_id, p_exam_id, v_course_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Submission access is not permitted';
    END IF;

    SELECT jsonb_build_object(
        'rostered', count(*),
        'submitted', count(s.id),
        'needs_attention', count(s.id) FILTER (WHERE s.status = 'error'),
        'invited', (SELECT count(*) FROM public.roster_invites AS i
                    WHERE i.exam_id = p_exam_id AND i.status = 'pending')
    ) INTO v_counts
    FROM public.exam_assignments AS a
    LEFT JOIN public.submissions AS s
      ON s.exam_id = a.exam_id AND s.student_id = a.student_id AND s.is_active
    WHERE a.exam_id = p_exam_id AND a.status = 'active';

    -- One row past the page shows whether another page exists.
    FOR v_row IN
        SELECT u.id, u.email,
               jsonb_build_object(
                   'student', public.viva_submission_student(u),
                   'submission', CASE WHEN s.id IS NULL THEN NULL ELSE public.viva_submission_fields(s) END
               ) AS item
        FROM public.exam_assignments AS a
        JOIN public.users AS u ON u.id = a.student_id
        LEFT JOIN public.submissions AS s
          ON s.exam_id = a.exam_id AND s.student_id = a.student_id AND s.is_active
        WHERE a.exam_id = p_exam_id
          AND a.status = 'active'
          AND (p_after_email IS NULL
               OR (u.email COLLATE "C", u.id) > (p_after_email COLLATE "C", p_after_student_id))
        ORDER BY u.email COLLATE "C", u.id
        LIMIT p_limit + 1
    LOOP
        v_count := v_count + 1;
        IF v_count > p_limit THEN
            v_more := true;
            EXIT;
        END IF;
        v_items := v_items || jsonb_build_array(v_row.item);
        v_last_email := v_row.email;
        v_last_id := v_row.id;
    END LOOP;

    RETURN jsonb_build_object(
        'exam_id', p_exam_id::text,
        'counts', v_counts,
        'students', v_items,
        'next_after', CASE WHEN v_more
                           THEN jsonb_build_object('email', v_last_email, 'student_id', v_last_id::text)
                      END
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_class_submissions_list(uuid, bigint, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_class_submissions_list(uuid, bigint, integer, text, uuid) TO service_role;

-- GET /IndividualSubmission: one submission, active or an earlier attempt.
CREATE OR REPLACE FUNCTION public.viva_submission_read(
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
    v_submission public.submissions;
    v_student public.users;
    v_course_id bigint;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID is required';
    END IF;

    SELECT s.* INTO v_submission
    FROM public.submissions AS s
    WHERE s.id = p_submission_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    SELECT e.course_id INTO v_course_id
    FROM public.exams AS e
    WHERE e.id = v_submission.exam_id;

    IF NOT EXISTS (
           SELECT 1 FROM public.exam_assignments AS a
           WHERE a.exam_id = v_submission.exam_id
             AND a.student_id = v_submission.student_id
             AND a.status = 'active')
       OR NOT (
           public.viva_submission_staff_access(p_actor_id, v_submission.exam_id, v_course_id)
           OR (v_submission.student_id = p_actor_id
               AND EXISTS (
                   SELECT 1 FROM public.enrollments AS en
                   WHERE en.course_id = v_course_id
                     AND en.user_id = p_actor_id
                     AND en.course_role = 'student'))
       ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Submission access is not permitted';
    END IF;

    SELECT u.* INTO v_student
    FROM public.users AS u
    WHERE u.id = v_submission.student_id;

    RETURN public.viva_submission_summary(v_submission, v_student) || jsonb_build_object(
        'exam_id', v_submission.exam_id::text,
        'is_active', v_submission.is_active,
        'storage', jsonb_build_object(
            'video_key', v_submission.video_r2_key,
            'report_key', v_submission.report_r2_key
        )
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_submission_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_submission_read(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 19. SERVER-ONLY UPLOAD COMPLETION
-- =====================================================================
-- Backs POST /CompleteUpload for videos (task 9.4, docs/api/upload-contract.md
-- section 8). The backend calls it only after checking the signed upload
-- token and the R2 object's real size and type. p_actor_id comes from the
-- verified session, p_exam_id and p_video_r2_key from the signed token.
--
-- Order: account, exam, course student, roster (the roster row is locked
-- so one student's completions run one at a time), then a replay check:
-- a submission already holding this key is returned as it is, even after
-- the deadline. Only then are a new upload's published, deadline and
-- single-attempt rules checked, the older active submission deactivated
-- and the new one inserted.
--
-- Errors use the contract's codes as the message (fixed text, no data):
-- PT401 inactive account; PT404 exam_not_found; PT403 not_course_student,
-- not_rostered, not_owner, exam_not_published, exam_closed; PT409
-- resubmission_not_allowed. Only service_role may execute it.
-- =====================================================================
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

    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.video_r2_key = p_video_r2_key;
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

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 20. SERVER-ONLY GRADE EXPORT
-- GET /ExportGrades (task 15.2, contract: docs/api/grade-export-contract.md,
-- Canvas layout: docs/api/canvas-gradebook-csv.md).
--
-- Only an instructor of the exam's course may export. The exam must have
-- a grade_approvals row; otherwise the call fails with PT409 and nothing
-- is exported. Inside an approved exam, only active submissions with
-- status 'approved' by actively rostered students are returned: every
-- other student is left out, so Canvas keeps whatever it already has.
--
-- Final score: the sum of the criterion_scores of the submission's main
-- grader, the one submission_graders row with is_second_grader = FALSE.
-- viva_score_submit (section 21) records that row when the first main
-- score is saved and lets no other grader save main scores. Everyone
-- else's scores (second graders, earlier graders before an instructor
-- took over) are never exported. An approved submission must have a main
-- grader with a score on every criterion of the exam's rubric; if any
-- does not, the call fails with PT409 rather than export a partial total.
--
-- Each call writes a grades.exported audit row, because the reply holds
-- every student's grade. Scores and points are decimal text with no
-- trailing zeros ('17.5'), so no precision is lost on the way to CSV.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_grade_export(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_criteria integer;
    v_points numeric;
    v_incomplete integer;
    v_students jsonb;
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

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'instructor'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Grade export is not permitted';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are not approved';
    END IF;

    SELECT count(*), coalesce(sum(rc.max_points), 0) INTO v_criteria, v_points
    FROM public.rubric_criteria AS rc
    WHERE rc.exam_id = p_exam_id;

    -- The main grader's scores on this exam's criteria, per approved submission.
    WITH approved AS (
        SELECT s.id, s.final_comment, u.email, u.full_name, u.sis_user_id
        FROM public.submissions AS s
        JOIN public.exam_assignments AS a
          ON a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'
        JOIN public.users AS u ON u.id = s.student_id
        WHERE s.exam_id = p_exam_id
          AND s.is_active
          AND s.status = 'approved'
    ), totals AS (
        SELECT ap.id,
               count(cs.id) AS scored,
               count(DISTINCT cs.criterion_id) AS criteria,
               coalesce(sum(cs.points), 0) AS score
        FROM approved AS ap
        LEFT JOIN public.criterion_scores AS cs
          ON cs.submission_id = ap.id
         AND cs.criterion_id IN (SELECT rc.id FROM public.rubric_criteria AS rc WHERE rc.exam_id = p_exam_id)
         AND cs.grader_id = (
             SELECT sg.grader_id FROM public.submission_graders AS sg
             WHERE sg.submission_id = cs.submission_id
               AND NOT sg.is_second_grader)
        GROUP BY ap.id
    )
    SELECT count(*) FILTER (WHERE v_criteria = 0 OR t.scored <> v_criteria OR t.criteria <> v_criteria),
           coalesce(jsonb_agg(jsonb_build_object(
               'email', ap.email,
               'full_name', ap.full_name,
               'sis_user_id', ap.sis_user_id,
               'score', trim_scale(t.score)::text,
               'comment', ap.final_comment
           ) ORDER BY ap.email COLLATE "C"), '[]'::jsonb)
    INTO v_incomplete, v_students
    FROM approved AS ap
    JOIN totals AS t ON t.id = ap.id;

    IF v_incomplete > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Approved grades are incomplete';
    END IF;

    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, new_value)
    VALUES (p_actor_id, 'grades.exported', 'exam', p_exam_id::text,
            jsonb_build_object('student_count', jsonb_array_length(v_students)));

    RETURN jsonb_build_object(
        'exam_id', p_exam_id::text,
        'title', v_exam.title,
        'points_possible', trim_scale(v_points)::text,
        'students', v_students
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grade_export(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grade_export(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 21. SERVER-ONLY SCORE SAVE
-- POST /SubmitScore (task 12.1, contract: docs/api/submit-score-contract.md).
-- Saves one criterion score by the caller, in one transaction with its
-- audit row (contract steps 3 to 7).
--
-- Who may score:
--   * an instructor of the exam's course;
--   * a TA of that course with a submission_graders row for the submission
--     or an exam_graders row for its exam. The course role is checked on
--     every call.
-- Like reading (section 18), only an active submission by an actively
-- rostered student can be scored.
--
-- One main grader per submission. Second graders (submission_graders
-- with is_second_grader = TRUE, task 20.1) save their own scores and never
-- claim. Anyone else saves main scores:
--   * no main grader yet: the caller becomes it (a submission_graders row
--     with is_second_grader = FALSE, audit action grading.claimed);
--   * the caller is the main grader: the score is saved;
--   * another grader is: PT409 'Submission is graded by another grader',
--     unless the caller is an instructor and passes p_take_over. Then the
--     claim moves to the caller (audit action grading.taken_over). The
--     earlier grader's scores stay but stop counting; the new main grader
--     scores every criterion before the export accepts the submission.
-- The submission row is locked first, so two graders cannot both claim.
--
-- Marked intervals (task 12.2): p_intervals NULL leaves the caller's saved
-- intervals as they are; an array (at most 100, possibly empty) replaces
-- the caller's grader_intervals rows for the submission. Each item is
-- {start_ms, end_ms, criterion_id, note} with integers 0 <= start_ms <
-- end_ms <= 2147483647, criterion_id null or in this exam's rubric, and
-- note null or at most 500 characters; else PT422. The score's audit row
-- then also holds the caller's intervals before and after, as
-- old_value.intervals and new_value.intervals (task 12.5, 2026-11-21).
-- =====================================================================
-- Task 12.2 added p_intervals; drop the old signature so a rerun of this
-- section leaves one function.
DROP FUNCTION IF EXISTS public.viva_score_submit(uuid, bigint, bigint, numeric, text, text, bigint, integer, boolean);
CREATE OR REPLACE FUNCTION public.viva_score_submit(
    p_actor_id uuid,
    p_submission_id bigint,
    p_criterion_id bigint,
    p_points numeric,
    p_decision text,
    p_comment text DEFAULT NULL,
    p_ai_suggestion_id bigint DEFAULT NULL,
    p_time_spent_ms integer DEFAULT NULL,
    p_take_over boolean DEFAULT false,
    p_intervals jsonb DEFAULT NULL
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
    v_role text;
    v_second boolean;
    v_main uuid;
    v_max numeric;
    v_comment text := nullif(btrim(p_comment), '');
    v_old public.criterion_scores%ROWTYPE;
    v_score public.criterion_scores%ROWTYPE;
    v_interval jsonb;
    v_old_intervals jsonb;
    v_new_intervals jsonb;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    -- Shape checks; the API checks these too (contract step 2).
    IF p_submission_id IS NULL OR p_submission_id <= 0 OR p_criterion_id IS NULL OR p_criterion_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Positive submission and criterion IDs are required';
    END IF;
    IF p_decision IS NULL OR p_decision NOT IN ('accepted', 'overridden', 'annotated') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Decision must be accepted, overridden or annotated';
    END IF;
    IF p_points IS NULL OR p_points < 0 OR p_points <> round(p_points, 2)
       OR (p_time_spent_ms IS NOT NULL AND p_time_spent_ms < 0) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Points or time spent are invalid';
    END IF;

    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    SELECT e.course_id INTO v_course_id FROM public.exams AS e WHERE e.id = v_submission.exam_id;
    SELECT en.course_role INTO v_role
    FROM public.enrollments AS en
    WHERE en.course_id = v_course_id AND en.user_id = p_actor_id;
    SELECT sg.is_second_grader INTO v_second
    FROM public.submission_graders AS sg
    WHERE sg.submission_id = p_submission_id AND sg.grader_id = p_actor_id;
    -- coalesce: with no enrollment v_role is NULL, and NOT NULL would let
    -- the caller through.
    IF NOT coalesce(
        v_role = 'instructor'
        OR (v_role = 'ta' AND (v_second IS NOT NULL OR EXISTS (
                SELECT 1 FROM public.exam_graders AS g
                WHERE g.exam_id = v_submission.exam_id AND g.grader_id = p_actor_id))),
        false
    ) OR NOT v_submission.is_active OR NOT EXISTS (
        SELECT 1 FROM public.exam_assignments AS a
        WHERE a.exam_id = v_submission.exam_id
          AND a.student_id = v_submission.student_id
          AND a.status = 'active'
    ) OR (p_take_over AND v_role IS DISTINCT FROM 'instructor') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Scoring is not permitted';
    END IF;
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are approved';
    END IF;

    SELECT rc.max_points INTO v_max
    FROM public.rubric_criteria AS rc
    WHERE rc.id = p_criterion_id AND rc.exam_id = v_submission.exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Criterion is not in this exam';
    END IF;
    IF p_points > v_max THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Points exceed the criterion maximum';
    END IF;
    IF p_ai_suggestion_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.ai_suggestions AS ai
        WHERE ai.id = p_ai_suggestion_id
          AND ai.submission_id = p_submission_id
          AND ai.criterion_id = p_criterion_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Suggestion is not for this submission and criterion';
    END IF;

    IF v_second IS NOT TRUE THEN
        SELECT sg.grader_id INTO v_main
        FROM public.submission_graders AS sg
        WHERE sg.submission_id = p_submission_id AND NOT sg.is_second_grader;
        IF v_main IS NULL THEN
            INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader)
            VALUES (p_submission_id, p_actor_id, false);
            INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id)
            VALUES (p_actor_id, 'grading.claimed', 'submission', p_submission_id::text, p_submission_id);
        ELSIF v_main <> p_actor_id THEN
            IF NOT p_take_over THEN
                RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Submission is graded by another grader';
            END IF;
            DELETE FROM public.submission_graders AS sg
            WHERE sg.submission_id = p_submission_id AND sg.grader_id = v_main;
            INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader)
            VALUES (p_submission_id, p_actor_id, false);
            INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, old_value, new_value)
            VALUES (p_actor_id, 'grading.taken_over', 'submission', p_submission_id::text, p_submission_id,
                    jsonb_build_object('grader_id', v_main), jsonb_build_object('grader_id', p_actor_id));
        END IF;
    END IF;

    SELECT * INTO v_old
    FROM public.criterion_scores AS cs
    WHERE cs.submission_id = p_submission_id AND cs.criterion_id = p_criterion_id AND cs.grader_id = p_actor_id;
    INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision, comment, ai_suggestion_id)
    VALUES (p_submission_id, p_criterion_id, p_actor_id, p_points, p_decision, v_comment, p_ai_suggestion_id)
    ON CONFLICT (submission_id, criterion_id, grader_id) DO UPDATE
        SET points = EXCLUDED.points,
            decision = EXCLUDED.decision,
            comment = EXCLUDED.comment,
            ai_suggestion_id = EXCLUDED.ai_suggestion_id,
            updated_at = now()
    RETURNING * INTO v_score;

    IF p_intervals IS NOT NULL THEN
        -- CASE keeps each cast behind its type check.
        IF (CASE WHEN jsonb_typeof(p_intervals) = 'array' THEN jsonb_array_length(p_intervals) > 100 ELSE true END) THEN
            RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Intervals are invalid for this submission';
        END IF;
        FOR v_interval IN SELECT e FROM jsonb_array_elements(p_intervals) AS e LOOP
            IF (CASE WHEN jsonb_typeof(v_interval) = 'object'
                     AND jsonb_typeof(v_interval -> 'start_ms') = 'number'
                     AND jsonb_typeof(v_interval -> 'end_ms') = 'number'
                     AND jsonb_typeof(coalesce(v_interval -> 'criterion_id', 'null')) IN ('null', 'string')
                     AND jsonb_typeof(coalesce(v_interval -> 'note', 'null')) IN ('null', 'string')
                THEN NOT (
                    (v_interval ->> 'start_ms')::numeric = trunc((v_interval ->> 'start_ms')::numeric)
                    AND (v_interval ->> 'end_ms')::numeric = trunc((v_interval ->> 'end_ms')::numeric)
                    AND (v_interval ->> 'start_ms')::numeric >= 0
                    AND (v_interval ->> 'end_ms')::numeric > (v_interval ->> 'start_ms')::numeric
                    AND (v_interval ->> 'end_ms')::numeric <= 2147483647
                    AND coalesce(length(v_interval ->> 'note'), 0) <= 500
                    -- Compared as text, so an out-of-range ID cannot fail a cast.
                    AND (v_interval ->> 'criterion_id' IS NULL OR EXISTS (
                        SELECT 1 FROM public.rubric_criteria AS rc
                        WHERE rc.id::text = v_interval ->> 'criterion_id' AND rc.exam_id = v_submission.exam_id)))
                ELSE true END)
            THEN
                RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Intervals are invalid for this submission';
            END IF;
        END LOOP;
        SELECT coalesce(jsonb_agg(jsonb_build_object('start_ms', gi.start_ms, 'end_ms', gi.end_ms,
                   'criterion_id', gi.criterion_id::text, 'note', gi.note) ORDER BY gi.start_ms, gi.end_ms, gi.id), '[]'::jsonb)
        INTO v_old_intervals
        FROM public.grader_intervals AS gi
        WHERE gi.submission_id = p_submission_id AND gi.grader_id = p_actor_id;
        DELETE FROM public.grader_intervals AS gi
        WHERE gi.submission_id = p_submission_id AND gi.grader_id = p_actor_id;
        INSERT INTO public.grader_intervals (submission_id, grader_id, criterion_id, start_ms, end_ms, note)
        SELECT p_submission_id, p_actor_id, (e ->> 'criterion_id')::bigint, (e ->> 'start_ms')::integer,
               (e ->> 'end_ms')::integer, nullif(btrim(e ->> 'note'), '')
        FROM jsonb_array_elements(p_intervals) AS e;
        SELECT coalesce(jsonb_agg(jsonb_build_object('start_ms', gi.start_ms, 'end_ms', gi.end_ms,
                   'criterion_id', gi.criterion_id::text, 'note', gi.note) ORDER BY gi.start_ms, gi.end_ms, gi.id), '[]'::jsonb)
        INTO v_new_intervals
        FROM public.grader_intervals AS gi
        WHERE gi.submission_id = p_submission_id AND gi.grader_id = p_actor_id;
    END IF;

    INSERT INTO public.audit_logs
        (actor_user_id, action, target_type, target_id, submission_id, criterion_id, old_value, new_value, time_spent_ms)
    VALUES (
        p_actor_id, 'score.' || p_decision, 'criterion_score', v_score.id::text, p_submission_id, p_criterion_id,
        -- Intervals are in the row only when the request replaced them (task 12.5).
        nullif(
            CASE WHEN v_old.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
                'points', trim_scale(v_old.points)::text, 'decision', v_old.decision, 'comment', v_old.comment) END
            || CASE WHEN p_intervals IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('intervals', v_old_intervals) END,
            '{}'::jsonb),
        jsonb_build_object('points', trim_scale(v_score.points)::text, 'decision', v_score.decision, 'comment', v_score.comment)
            || CASE WHEN p_intervals IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('intervals', v_new_intervals) END,
        p_time_spent_ms
    );

    RETURN jsonb_build_object(
        'score_id', v_score.id::text,
        'submission_id', p_submission_id::text,
        'criterion_id', p_criterion_id::text,
        'grader_id', p_actor_id,
        'is_main_grader', v_second IS NOT TRUE,
        'points', to_char(v_score.points, 'FM9990.00'),
        'decision', v_score.decision,
        'comment', v_score.comment,
        'ai_suggestion_id', v_score.ai_suggestion_id::text,
        'created_at', to_char(v_score.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updated_at', to_char(v_score.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_score_submit(uuid, bigint, bigint, numeric, text, text, bigint, integer, boolean, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_score_submit(uuid, bigint, bigint, numeric, text, text, bigint, integer, boolean, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 22. SERVER-ONLY TRANSCRIPTION JOBS
-- The WhisperX worker's queue (tasks 10.1-10.4; worker spec
-- docs/superpowers/specs/2026-11-05-whisperx-worker-design.md). The API's
-- internal routes call these with the worker's shared secret; there is no
-- user, so there is no p_actor_id.
--
-- Status of an active submission:
--   uploaded           waiting; claimed oldest first
--   transcribing       claimed; transcripts.attempts counts this attempt
--   ready_for_grading  transcript saved (viva_transcript_save)
--   error              3 attempts failed; error_message says why
-- A failed attempt (viva_transcription_fail) goes back to 'uploaded' while
-- attempts < 3. A worker that dies mid-job reports nothing: after
-- p_lease_seconds the job is claimed again, or set to 'error' if it has
-- had its 3 attempts. Recordings are never changed or deleted.
-- =====================================================================
ALTER TABLE public.transcripts ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

-- The oldest waiting submission, or none. Also gives up on jobs that
-- have used all 3 attempts. SKIP LOCKED keeps two claims from returning
-- the same submission.
CREATE OR REPLACE FUNCTION public.viva_transcription_claim(
    p_lease_seconds integer DEFAULT 7200
)
RETURNS TABLE (submission_id bigint, video_r2_key text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_stale timestamptz := now() - make_interval(secs => greatest(coalesce(p_lease_seconds, 7200), 60));
    v_id bigint;
    v_key text;
    v_attempt integer;
BEGIN
    WITH gave_up AS (
        UPDATE public.submissions AS s
        SET status = 'error',
            error_message = 'Transcription did not finish after 3 attempts'
        FROM public.transcripts AS t
        WHERE t.submission_id = s.id
          AND s.is_active
          AND t.attempts >= 3
          AND (s.status = 'uploaded' OR (s.status = 'transcribing' AND t.claimed_at < v_stale))
        RETURNING s.id
    )
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id)
    SELECT 'transcription.gave_up', 'submission', g.id::text, g.id FROM gave_up AS g;

    SELECT s.id, s.video_r2_key INTO v_id, v_key
    FROM public.submissions AS s
    LEFT JOIN public.transcripts AS t ON t.submission_id = s.id
    WHERE s.is_active
      AND coalesce(t.attempts, 0) < 3
      AND (s.status = 'uploaded' OR (s.status = 'transcribing' AND t.claimed_at < v_stale))
    ORDER BY s.uploaded_at, s.id
    LIMIT 1
    FOR UPDATE OF s SKIP LOCKED;
    IF v_id IS NULL THEN
        RETURN;
    END IF;

    INSERT INTO public.transcripts (submission_id, attempts, claimed_at)
    VALUES (v_id, 1, now())
    ON CONFLICT ON CONSTRAINT transcripts_submission_id_key DO UPDATE
        SET attempts = public.transcripts.attempts + 1, claimed_at = now()
    RETURNING attempts INTO v_attempt;
    UPDATE public.submissions SET status = 'transcribing', error_message = NULL WHERE id = v_id;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('transcription.claimed', 'submission', v_id::text, v_id, jsonb_build_object('attempt', v_attempt));

    submission_id := v_id;
    video_r2_key := v_key;
    RETURN NEXT;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcription_claim(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcription_claim(integer) TO service_role;

-- Saves the worker's transcript: replaces the segments, maps speakers and
-- sets 'ready_for_grading'. Once a transcript is saved a replay changes
-- nothing (the first result wins, and grading may already cite segments).
--
-- Speakers (task 10.5): the raw speaker with the most speech is the
-- student and the next is the examiner; any others stay 'unknown'. In the
-- 10.6 mock exams (eval/speaker_labels) the candidate spoke most in 10 of
-- 10 logs. Graders correct a reversed recording with viva_speakers_swap.
--
-- Returns true when saved now, false when already saved. Not void:
-- PostgREST answers void with a bodyless 204, which httpx on Python
-- Workers cannot read. The drop is needed to change the return type.
DROP FUNCTION IF EXISTS public.viva_transcript_save(bigint, text, text, jsonb);
CREATE OR REPLACE FUNCTION public.viva_transcript_save(
    p_submission_id bigint,
    p_speech_model text,
    p_full_text text,
    p_segments jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_submission public.submissions%ROWTYPE;
    v_count integer;
BEGIN
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    IF NOT v_submission.is_active THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Submission is not active';
    END IF;
    IF v_submission.status IN ('ready_for_grading', 'graded', 'approved') THEN
        RETURN false;
    END IF;
    -- Numbered 1..n, as backend/src/transcripts/segments.py builds them.
    IF jsonb_typeof(p_segments) IS DISTINCT FROM 'array' OR jsonb_array_length(p_segments) = 0
       OR p_speech_model IS NULL OR btrim(p_speech_model) = '' OR length(p_speech_model) > 60
       OR EXISTS (
           SELECT 1 FROM jsonb_array_elements(p_segments) WITH ORDINALITY AS e(seg, n)
           WHERE jsonb_typeof(e.seg) IS DISTINCT FROM 'object'
              OR (e.seg ->> 'segment_no') IS DISTINCT FROM e.n::text
              -- CASE so the casts run only on numbers (OR has no fixed order).
              OR CASE WHEN jsonb_typeof(e.seg -> 'start_ms') = 'number' AND jsonb_typeof(e.seg -> 'end_ms') = 'number'
                      THEN (e.seg ->> 'start_ms')::numeric < 0
                        OR (e.seg ->> 'end_ms')::numeric <= (e.seg ->> 'start_ms')::numeric
                        OR (e.seg ->> 'end_ms')::numeric > 2147483647
                        OR (e.seg ->> 'start_ms')::numeric <> trunc((e.seg ->> 'start_ms')::numeric)
                        OR (e.seg ->> 'end_ms')::numeric <> trunc((e.seg ->> 'end_ms')::numeric)
                      ELSE true END
              OR jsonb_typeof(e.seg -> 'raw_speaker') IS DISTINCT FROM 'string'
              OR length(e.seg ->> 'raw_speaker') NOT BETWEEN 1 AND 10
              OR jsonb_typeof(e.seg -> 'text') IS DISTINCT FROM 'string'
              OR btrim(e.seg ->> 'text') = '')
    THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid transcript segments';
    END IF;

    DELETE FROM public.transcript_segments AS ts WHERE ts.submission_id = p_submission_id;
    WITH seg AS (
        SELECT (e ->> 'segment_no')::integer AS segment_no,
               (e ->> 'start_ms')::integer AS start_ms,
               (e ->> 'end_ms')::integer AS end_ms,
               e ->> 'raw_speaker' AS raw_speaker,
               e ->> 'text' AS text
        FROM jsonb_array_elements(p_segments) AS e
    ), ranked AS (
        SELECT seg.raw_speaker,
               row_number() OVER (ORDER BY sum(seg.end_ms - seg.start_ms) DESC, seg.raw_speaker) AS place
        FROM seg
        GROUP BY seg.raw_speaker
    )
    INSERT INTO public.transcript_segments (submission_id, segment_no, start_ms, end_ms, raw_speaker, speaker, text)
    SELECT p_submission_id, seg.segment_no, seg.start_ms, seg.end_ms, seg.raw_speaker,
           CASE r.place WHEN 1 THEN 'student' WHEN 2 THEN 'examiner' ELSE 'unknown' END,
           seg.text
    FROM seg
    JOIN ranked AS r ON r.raw_speaker = seg.raw_speaker;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    INSERT INTO public.transcripts (submission_id, speech_model, full_text, attempts, speakers_swapped, completed_at)
    VALUES (p_submission_id, p_speech_model, p_full_text, 1, false, now())
    ON CONFLICT ON CONSTRAINT transcripts_submission_id_key DO UPDATE
        SET speech_model = EXCLUDED.speech_model,
            full_text = EXCLUDED.full_text,
            attempts = greatest(public.transcripts.attempts, 1),
            speakers_swapped = false,
            completed_at = now();
    UPDATE public.submissions AS s
    SET status = 'ready_for_grading',
        error_message = NULL,
        duration_ms = coalesce(s.duration_ms,
            (SELECT max(ts.end_ms) FROM public.transcript_segments AS ts WHERE ts.submission_id = p_submission_id))
    WHERE s.id = p_submission_id;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('transcription.completed', 'submission', p_submission_id::text, p_submission_id,
            jsonb_build_object('segments', v_count, 'speech_model', p_speech_model));
    RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcript_save(bigint, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcript_save(bigint, text, text, jsonb) TO service_role;

-- Records a failed attempt (task 10.4). Under 3 attempts the submission
-- goes back to 'uploaded' for the next claim; at 3 it becomes 'error'
-- with a message for staff. p_reason is one of the codes below, so no
-- worker or provider text is stored. A failure for a job that is no longer
-- 'transcribing' (it was saved or given up meanwhile) changes nothing.
CREATE OR REPLACE FUNCTION public.viva_transcription_fail(
    p_submission_id bigint,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_submission public.submissions%ROWTYPE;
    v_attempts integer;
    v_message text;
BEGIN
    v_message := CASE p_reason
        WHEN 'no_speech' THEN 'No speech was found in the recording'
        WHEN 'bad_transcript' THEN 'The transcript could not be read'
        WHEN 'download_failed' THEN 'The recording could not be downloaded'
        WHEN 'transcriber_failed' THEN 'The transcriber could not process the recording'
    END;
    IF v_message IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Unknown failure reason';
    END IF;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    IF NOT v_submission.is_active THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Submission is not active';
    END IF;
    SELECT t.attempts INTO v_attempts FROM public.transcripts AS t WHERE t.submission_id = p_submission_id;
    IF v_submission.status <> 'transcribing' THEN
        RETURN jsonb_build_object('status', v_submission.status, 'attempts', coalesce(v_attempts, 0));
    END IF;

    UPDATE public.submissions
    SET status = CASE WHEN v_attempts >= 3 THEN 'error' ELSE 'uploaded' END,
        error_message = CASE WHEN v_attempts >= 3 THEN v_message || ' (3 attempts)' END
    WHERE id = p_submission_id
    RETURNING * INTO v_submission;
    UPDATE public.transcripts SET claimed_at = NULL WHERE submission_id = p_submission_id;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('transcription.failed', 'submission', p_submission_id::text, p_submission_id,
            jsonb_build_object('attempt', v_attempts, 'reason', p_reason, 'status', v_submission.status));
    RETURN jsonb_build_object('status', v_submission.status, 'attempts', v_attempts);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcription_fail(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcription_fail(bigint, text) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 23. SERVER-ONLY SPEAKER SWAP
-- POST /SwapSpeakers (task 10.5). Section 22 guesses which speaker is the
-- student; a grader who hears it reversed sets p_speakers_swapped and
-- every 'student' segment becomes 'examiner' and back. 'unknown' stays.
-- The call names the state wanted, not a toggle, so a repeated click or a
-- retried request cannot undo itself; the reply is the mapping either way.
--
-- Who may swap: whoever may score the submission (section 21: an
-- instructor of the course, or a TA assigned by submission_graders or
-- exam_graders), on an active submission of an actively rostered student,
-- before the exam's grades are approved.
-- =====================================================================
ALTER TABLE public.transcripts ADD COLUMN IF NOT EXISTS speaker_revision integer NOT NULL DEFAULT 0 CHECK (speaker_revision >= 0);
ALTER TABLE public.transcript_segments ADD COLUMN IF NOT EXISTS original_speaker varchar(20)
    CHECK (original_speaker IN ('student', 'examiner', 'unknown') AND original_speaker <> speaker);

-- The raw voice keeps its baseline mapping even when a grader corrects
-- one utterance from that voice. Consumers grade the effective ts.speaker.
CREATE OR REPLACE FUNCTION public.viva_speaker_summary(p_submission_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(voices) ORDER BY speech_ms DESC, raw_speaker), '[]'::jsonb)
    FROM (
        SELECT ts.raw_speaker, min(coalesce(ts.original_speaker, ts.speaker)) AS speaker,
               sum(ts.end_ms - ts.start_ms) AS speech_ms
        FROM public.transcript_segments AS ts WHERE ts.submission_id = p_submission_id
        GROUP BY ts.raw_speaker
    ) AS voices;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_speaker_summary(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_speaker_summary(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_transcript_is_grader(p_actor_id uuid, p_submission public.submissions, p_course_id bigint)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT public.viva_submission_staff_access(p_actor_id, p_submission.exam_id, p_course_id)
        OR EXISTS (SELECT 1 FROM public.submission_graders AS sg
                   JOIN public.enrollments AS en ON en.user_id = sg.grader_id AND en.course_id = p_course_id
                   WHERE sg.submission_id = p_submission.id AND sg.grader_id = p_actor_id AND en.course_role = 'ta');
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcript_is_grader(uuid, public.submissions, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcript_is_grader(uuid, public.submissions, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_speaker_edit_lock(
    p_actor_id uuid,
    p_submission_id bigint
)
RETURNS public.transcripts
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_submission public.submissions%ROWTYPE;
    v_course_id bigint;
    v_transcript public.transcripts%ROWTYPE;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID and speakers_swapped are required';
    END IF;

    -- Grade approval locks the exam before updating submissions. Use that
    -- order so an approval and a speaker correction cannot cross.
    SELECT e.course_id INTO v_course_id FROM public.submissions AS s
    JOIN public.exams AS e ON e.id = s.exam_id WHERE s.id = p_submission_id FOR SHARE OF e;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    IF NOT public.viva_transcript_is_grader(p_actor_id, v_submission, v_course_id)
       OR NOT v_submission.is_active OR NOT EXISTS (
        SELECT 1 FROM public.exam_assignments AS a
        WHERE a.exam_id = v_submission.exam_id
          AND a.student_id = v_submission.student_id
          AND a.status = 'active'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Speaker swap is not permitted';
    END IF;
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are approved';
    END IF;
    SELECT * INTO v_transcript FROM public.transcripts AS t WHERE t.submission_id = p_submission_id;
    IF v_transcript.completed_at IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Transcript is not ready';
    END IF;

    RETURN v_transcript;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_speaker_edit_lock(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_speaker_edit_lock(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_speakers_swap(p_actor_id uuid, p_submission_id bigint, p_speakers_swapped boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_transcript public.transcripts%ROWTYPE;
BEGIN
    v_transcript := public.viva_speaker_edit_lock(p_actor_id, p_submission_id);
    IF p_speakers_swapped IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID and speakers_swapped are required';
    END IF;
    IF v_transcript.speakers_swapped <> p_speakers_swapped THEN
        UPDATE public.transcript_segments
        SET speaker = CASE speaker WHEN 'student' THEN 'examiner' WHEN 'examiner' THEN 'student' ELSE speaker END,
            original_speaker = CASE original_speaker WHEN 'student' THEN 'examiner' WHEN 'examiner' THEN 'student' ELSE original_speaker END
        WHERE submission_id = p_submission_id;
        UPDATE public.transcripts SET speakers_swapped = p_speakers_swapped, speaker_revision = speaker_revision + 1
        WHERE submission_id = p_submission_id;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, old_value, new_value)
        VALUES (p_actor_id, 'transcript.speakers_swapped', 'submission', p_submission_id::text, p_submission_id,
                jsonb_build_object('speakers_swapped', v_transcript.speakers_swapped),
                jsonb_build_object('speakers_swapped', p_speakers_swapped));
    END IF;

    RETURN jsonb_build_object(
        'submission_id', p_submission_id::text,
        'speakers_swapped', p_speakers_swapped,
        'speakers', public.viva_speaker_summary(p_submission_id)
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_speakers_swap(uuid, bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_speakers_swap(uuid, bigint, boolean) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 24. SERVER-ONLY TRANSCRIPT READ
-- GET /Transcript (task 10.3 demo, contract:
-- docs/api/transcription-jobs-contract.md). Returns a submission's
-- numbered segments with their mapped speakers, for the review page and
-- its swap button (section 23).
--
-- Who may read: whoever may read the submission (section 18: an
-- instructor of the course, a TA through exam_graders, or the student who
-- owns it), plus a TA assigned by submission_graders, who may also swap.
-- Work by students removed from the roster is hidden from everyone, as in
-- section 18. Earlier attempts and approved exams stay readable; nothing
-- is written.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_transcript_annotated_read(
    p_actor_id uuid,
    p_submission_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_submission public.submissions%ROWTYPE;
    v_course_id bigint;
    v_transcript public.transcripts%ROWTYPE;
    v_grader boolean;
BEGIN
    SELECT u.is_active INTO v_active
    FROM public.users AS u
    WHERE u.id = p_actor_id;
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
    v_grader := public.viva_transcript_is_grader(p_actor_id, v_submission, v_course_id);

    IF NOT EXISTS (
           SELECT 1 FROM public.exam_assignments AS a
           WHERE a.exam_id = v_submission.exam_id
             AND a.student_id = v_submission.student_id
             AND a.status = 'active')
       OR NOT (
           v_grader
           OR EXISTS (
               SELECT 1 FROM public.enrollments AS en
               WHERE en.course_id = v_course_id
                 AND en.user_id = p_actor_id
                 AND en.course_role = 'student' AND v_submission.student_id = p_actor_id)
       ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Transcript access is not permitted';
    END IF;

    SELECT * INTO v_transcript FROM public.transcripts AS t WHERE t.submission_id = p_submission_id;
    IF v_transcript.completed_at IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Transcript is not ready';
    END IF;

    RETURN jsonb_build_object(
        'submission_id', p_submission_id::text,
        'speech_model', v_transcript.speech_model,
        'completed_at', v_transcript.completed_at,
        'speakers_swapped', v_transcript.speakers_swapped,
        'speaker_revision', v_transcript.speaker_revision,
        'can_correct_speakers', v_grader AND v_submission.is_active AND NOT EXISTS (
            SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id),
        'speakers', public.viva_speaker_summary(p_submission_id),
        'segments', (
            SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                       'segment_id', ts.id::text, 'segment_no', ts.segment_no,
                       'start_ms', ts.start_ms, 'end_ms', ts.end_ms,
                       'speaker', ts.speaker, 'original_speaker', ts.original_speaker, 'raw_speaker', ts.raw_speaker, 'text', ts.text))
                   ORDER BY ts.segment_no), '[]'::jsonb)
            FROM public.transcript_segments AS ts
            WHERE ts.submission_id = p_submission_id
        )
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcript_annotated_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcript_annotated_read(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_transcript_read(p_actor_id uuid, p_submission_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT public.viva_transcript_annotated_read(p_actor_id, p_submission_id) - 'speaker_revision' - 'can_correct_speakers';
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcript_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcript_read(uuid, bigint) TO service_role;

-- Both actions set an explicit role. The revision protects another grader's
-- intervening change; replaying an already-satisfied request is harmless.
CREATE OR REPLACE FUNCTION public.viva_transcript_speakers_set(
    p_actor_id uuid, p_submission_id bigint, p_expected_revision integer,
    p_scope text, p_segment_id bigint, p_speaker text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_transcript public.transcripts%ROWTYPE;
    v_segment public.transcript_segments%ROWTYPE;
    v_changed integer;
BEGIN
    v_transcript := public.viva_speaker_edit_lock(p_actor_id, p_submission_id);
    IF p_expected_revision IS NULL OR p_expected_revision < 0 OR p_scope IS NULL OR p_speaker IS NULL
       OR NOT ((p_scope = 'all_student' AND p_segment_id IS NULL AND p_speaker = 'student')
          OR (p_scope = 'segment' AND p_segment_id IS NOT NULL AND p_segment_id > 0
              AND p_speaker IN ('student', 'examiner', 'unknown'))) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid speaker correction';
    END IF;
    IF p_scope = 'segment' THEN
        SELECT * INTO v_segment FROM public.transcript_segments AS ts
        WHERE ts.submission_id = p_submission_id AND ts.id = p_segment_id;
        IF NOT FOUND OR (p_speaker = 'unknown' AND coalesce(v_segment.original_speaker, v_segment.speaker) <> 'unknown') THEN
            RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Invalid speaker correction';
        END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM public.transcript_segments AS ts WHERE ts.submission_id = p_submission_id
               AND (p_scope = 'all_student' OR ts.id = p_segment_id) AND ts.speaker <> p_speaker) THEN
        IF v_transcript.speaker_revision <> p_expected_revision THEN
            RAISE EXCEPTION USING ERRCODE = 'PT412', MESSAGE = 'Speaker labels have changed';
        END IF;
        UPDATE public.transcript_segments AS ts
        SET original_speaker = nullif(coalesce(ts.original_speaker, ts.speaker), p_speaker), speaker = p_speaker
        WHERE ts.submission_id = p_submission_id AND (p_scope = 'all_student' OR ts.id = p_segment_id) AND ts.speaker <> p_speaker;
        GET DIAGNOSTICS v_changed = ROW_COUNT;
        UPDATE public.transcripts SET speaker_revision = speaker_revision + 1 WHERE submission_id = p_submission_id;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, old_value, new_value)
        VALUES (p_actor_id, 'transcript.speakers_corrected', 'submission', p_submission_id::text, p_submission_id,
                jsonb_strip_nulls(jsonb_build_object('revision', v_transcript.speaker_revision, 'speaker', v_segment.speaker)),
                jsonb_strip_nulls(jsonb_build_object('scope', p_scope, 'segment_id', p_segment_id::text, 'speaker', p_speaker,
                                                     'changed_segments', v_changed, 'revision', v_transcript.speaker_revision + 1)));
    END IF;
    RETURN public.viva_transcript_annotated_read(p_actor_id, p_submission_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_transcript_speakers_set(uuid, bigint, integer, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_transcript_speakers_set(uuid, bigint, integer, text, bigint, text) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 25. SERVER-ONLY REPORT ATTACHMENT
-- Backs POST /CompleteUpload for PDF reports (task 9.4, upload contract
-- C2). The report is stored in the reports bucket and linked to the
-- student's active submission through submissions.report_r2_key. The
-- backend calls it only after checking the signed upload token and the
-- R2 object's real size and type; p_actor_id comes from the verified
-- session, p_exam_id and p_report_r2_key from the signed token.
--
-- A video must be completed first: the frontend uploads videos before
-- the report, and a new video creates a new submission without a report,
-- so the student attaches the report again. A newer report replaces the
-- older key; the older object stays in R2 (retention is open, R1).
--
-- Order: account, exam, course student, roster (the roster row is locked,
-- as in section 19, so a report and a video for the same student run one
-- at a time), then a replay check: a submission already holding this key
-- is returned as it is, even after the deadline. Only then are the
-- published, deadline, active-submission and approved-grades rules
-- checked.
--
-- Errors use the contract's codes as the message (fixed text, no data):
-- PT401 inactive account; PT404 exam_not_found; PT403 not_course_student,
-- not_rostered, not_owner, exam_not_published, exam_closed; PT409
-- submission_required, grades_locked. Only service_role may execute it.
-- =====================================================================
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS report_uploaded_at TIMESTAMPTZ;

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

    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.report_r2_key = p_report_r2_key;
    IF FOUND THEN
        IF v_submission.student_id <> p_actor_id OR v_submission.exam_id <> p_exam_id THEN
            RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'not_owner';
        END IF;
        RETURN jsonb_build_object(
            'submission_id', v_submission.id, 'attached_at', v_submission.report_uploaded_at, 'replay', true);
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


-- =====================================================================
-- 26. SERVER-ONLY STUDENT EXAM READ
-- GET /StudentExam: the instructions and question prompts a student sees
-- on the Take Your Oral Exam page. Never sample answers or the rubric:
-- sample answers go to the AI grading assistant only (section 2), and
-- the rubric is for graders.
--
-- Visible to the same students as section 13 lists it for: active
-- account (else PT401), published exam, active roster row, and a
-- 'student' enrollment in the exam's course. Anything else, including a
-- missing exam, is PT404 'Exam not found', so the reply never shows that
-- an exam the caller may not take exists. Past-due exams stay readable,
-- as in section 13; the upload endpoints enforce deadlines.
--
-- due_at uses section 13's format. Only service_role may execute it.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_student_exam_read(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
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
    JOIN public.exam_assignments AS a
      ON a.exam_id = e.id
     AND a.student_id = p_actor_id
     AND a.status = 'active'
    JOIN public.enrollments AS en
      ON en.course_id = e.course_id
     AND en.user_id = p_actor_id
     AND en.course_role = 'student'
    WHERE e.id = p_exam_id
      AND e.is_published;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;

    RETURN jsonb_build_object(
        'exam_id', v_exam.id::text,
        'course_id', v_exam.course_id::text,
        'title', v_exam.title,
        'instructions', v_exam.instructions,
        'due_at', to_char(v_exam.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'questions', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'question_id', q.id::text, 'question_number', q.question_number, 'prompt', q.prompt)
                   ORDER BY q.question_number), '[]'::jsonb)
            FROM public.questions AS q
            WHERE q.exam_id = v_exam.id
        )
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_student_exam_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_student_exam_read(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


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


-- =====================================================================
-- 28. SERVER-ONLY GRADE APPROVAL
-- GET /GradeApproval and POST /ApproveGrades (task 12.4, contract:
-- docs/api/grade-approval-contract.md).
--
-- Only an instructor of the exam's course may read the approval state or
-- approve; TAs cannot. The state lists every active submission by an
-- actively rostered student with its main grader's total (the same rule
-- as the export in section 20), and the exam's grade_approvals row if any.
--
-- Approval is all or nothing, once per exam:
--   * every listed submission needs a main grader with a score on every
--     rubric criterion, else PT409 'Grades for this exam are incomplete'
--     (this includes submissions still uploading or transcribing, and an
--     exam with no rubric);
--   * at least one submission must be listed, else PT409 'There are no
--     submissions to approve';
--   * an approved exam stays approved: PT409 'Grades for this exam are
--     already approved'.
-- Approving writes the grade_approvals row, sets every listed submission
-- to status 'approved' and writes one grades.approved audit row with each
-- submission's total, in one transaction. Rostered students without a
-- submission get no grade; after approval they can no longer submit
-- (sections 19, 25 and 27 refuse with grades_locked), and no score can
-- change (section 21).
--
-- The exam row and then its active submissions are locked first. A score
-- save locks its submission before it checks grade_approvals, so a save
-- either finishes before the approval reads the scores or is refused.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_grade_approval_state(p_exam_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH criteria AS (
        SELECT count(*) AS n, coalesce(sum(rc.max_points), 0) AS points
        FROM public.rubric_criteria AS rc
        WHERE rc.exam_id = p_exam_id
    ), listed AS (
        SELECT s.id, s.student_id, s.status, u.email, u.full_name,
               (SELECT sg.grader_id FROM public.submission_graders AS sg
                WHERE sg.submission_id = s.id AND NOT sg.is_second_grader) AS main_grader
        FROM public.submissions AS s
        JOIN public.exam_assignments AS a
          ON a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'
        JOIN public.users AS u ON u.id = s.student_id
        WHERE s.exam_id = p_exam_id AND s.is_active
    ), totals AS (
        SELECT l.*,
               count(cs.id) AS scored,
               sum(cs.points) AS score
        FROM listed AS l
        LEFT JOIN public.criterion_scores AS cs
          ON cs.submission_id = l.id
         AND cs.grader_id = l.main_grader
         AND cs.criterion_id IN (SELECT rc.id FROM public.rubric_criteria AS rc WHERE rc.exam_id = p_exam_id)
        GROUP BY l.id, l.student_id, l.status, l.email, l.full_name, l.main_grader
    )
    SELECT jsonb_build_object(
        'exam_id', e.id::text,
        'title', e.title,
        'criteria_count', c.n,
        'points_possible', trim_scale(c.points)::text,
        'rostered', (SELECT count(*) FROM public.exam_assignments AS a
                     WHERE a.exam_id = p_exam_id AND a.status = 'active'),
        'approval', (SELECT jsonb_build_object(
                         'approved_at', to_char(ga.approved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                         'approved_by', CASE WHEN ap.id IS NULL THEN NULL
                                             ELSE jsonb_build_object('full_name', ap.full_name, 'email', ap.email) END)
                     FROM public.grade_approvals AS ga
                     LEFT JOIN public.users AS ap ON ap.id = ga.approved_by
                     WHERE ga.exam_id = p_exam_id),
        'submissions', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'submission_id', t.id::text,
                       'student_id', t.student_id,
                       'full_name', t.full_name,
                       'email', t.email,
                       'status', t.status,
                       'scored', t.scored,
                       'score', CASE WHEN t.main_grader IS NULL THEN NULL ELSE trim_scale(coalesce(t.score, 0))::text END,
                       'complete', c.n > 0 AND t.main_grader IS NOT NULL AND t.scored = c.n
                   ) ORDER BY lower(coalesce(t.full_name, t.email)), t.email COLLATE "C")
            FROM totals AS t), '[]'::jsonb)
    )
    FROM public.exams AS e
    CROSS JOIN criteria AS c
    WHERE e.id = p_exam_id;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grade_approval_state(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grade_approval_state(bigint) TO service_role;

-- Shared checks: an active caller who teaches the exam's course.
-- p_lock locks the exam row, so two approvals of one exam run one at a time.
CREATE OR REPLACE FUNCTION public.viva_grade_approval_access(p_actor_id uuid, p_exam_id bigint, p_lock boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_course_id bigint;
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
    IF p_lock THEN
        SELECT e.course_id INTO v_course_id FROM public.exams AS e WHERE e.id = p_exam_id FOR UPDATE;
    ELSE
        SELECT e.course_id INTO v_course_id FROM public.exams AS e WHERE e.id = p_exam_id;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'instructor'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Grade approval is not permitted';
    END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grade_approval_access(uuid, bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grade_approval_access(uuid, bigint, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_grade_approval_read(p_actor_id uuid, p_exam_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    PERFORM public.viva_grade_approval_access(p_actor_id, p_exam_id, false);
    RETURN public.viva_grade_approval_state(p_exam_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grade_approval_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grade_approval_read(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_grade_approve(p_actor_id uuid, p_exam_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_state jsonb;
    v_ids bigint[];
BEGIN
    PERFORM public.viva_grade_approval_access(p_actor_id, p_exam_id, true);
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are already approved';
    END IF;
    PERFORM 1 FROM public.submissions AS s
    WHERE s.exam_id = p_exam_id AND s.is_active
    ORDER BY s.id
    FOR UPDATE;

    v_state := public.viva_grade_approval_state(p_exam_id);
    IF jsonb_array_length(v_state -> 'submissions') = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'There are no submissions to approve';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_state -> 'submissions') AS item
        WHERE NOT (item ->> 'complete')::boolean
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are incomplete';
    END IF;

    SELECT array_agg((item ->> 'submission_id')::bigint) INTO v_ids
    FROM jsonb_array_elements(v_state -> 'submissions') AS item;
    INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES (p_exam_id, p_actor_id);
    UPDATE public.submissions AS s SET status = 'approved' WHERE s.id = ANY (v_ids);
    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, new_value)
    VALUES (p_actor_id, 'grades.approved', 'exam', p_exam_id::text, jsonb_build_object(
        'submission_count', cardinality(v_ids),
        'scores', (SELECT jsonb_object_agg(item ->> 'submission_id', item ->> 'score')
                   FROM jsonb_array_elements(v_state -> 'submissions') AS item)));

    RETURN public.viva_grade_approval_state(p_exam_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grade_approve(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grade_approve(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 29. SERVER-ONLY PRELIMINARY GRADING JOBS
-- Task 13.2 slice B (Rahil Desai) with task 12.5's audit rows; contract:
-- docs/api/grading-jobs-contract.md.
--
-- A grader asks for AI suggestions (viva_grading_start). The CS Launch
-- grading worker claims the job through the API (viva_grading_claim),
-- the API builds the ARC request from the returned exam data, and the
-- reply comes back through the API: checked suggestions are saved by
-- viva_grading_complete, a worker error or a rejected reply by
-- viva_grading_fail.
--
-- grading_jobs: one row per submission. state
--   queued   waiting for the worker
--   running  claimed; attempts counts this claim
--   done     suggestions saved (any mix of supported/unsupported/failed)
--   failed   reason holds a lowercase code: the worker's (arc_timeout,
--            arc_unreachable, arc_http_<status>, arc_bad_json, bad_job),
--            check_reply's (invalid_json, truncated, ...), gave_up
--            (3 claims without a result), or not_gradable (the
--            submission was replaced or its exam approved).
-- Starting again returns a queued, running or done job unchanged; only a
-- failed job is queued again (attempts start over). Earlier suggestion
-- rows are kept; readers take the newest.
--
-- Who may start or read a job: an instructor of the course, or a TA of
-- the course assigned to the submission (submission_graders) or its exam
-- (exam_graders), as for score saves (section 21). Only an active
-- submission by an actively rostered student, with a saved transcript and
-- a rubric, in an exam whose grades are not approved.
--
-- Citations: a supported suggestion's segments must belong to this
-- submission and be student segments when the result is saved. The
-- submission row is locked first, as viva_speakers_swap does, so a swap
-- cannot land between that check and the save. Unsupported and failed
-- suggestions have no points and keep no citations (the IDs they cited
-- may not exist).
--
-- Audit rows (task 12.5): ai_grading.started (the grader; old_value holds
-- the failed state when a failed job is restarted), ai_grading.claimed,
-- ai_grading.completed (counts, model, prompt version, suggestion IDs),
-- ai_grading.failed (reason) and ai_grading.gave_up. Worker steps have no
-- actor.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.grading_jobs (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
    requested_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
    state         VARCHAR(20) NOT NULL DEFAULT 'queued'
                  CHECK (state IN ('queued', 'running', 'done', 'failed')),
    reason        VARCHAR(40),
    attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    claimed_at    TIMESTAMPTZ,
    requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    CHECK ((state = 'failed') = (reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_grading_jobs_waiting
    ON public.grading_jobs (requested_at, id) WHERE state IN ('queued', 'running');
ALTER TABLE public.grading_jobs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.grading_jobs IS 'Preliminary AI grading requests, one per submission (section 29)';

-- The caller may run AI grading on this submission (see above). Shared by
-- start and status; PT403 otherwise.
CREATE OR REPLACE FUNCTION public.viva_grading_access(
    p_actor_id uuid,
    p_submission public.submissions
)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
    v_role text;
BEGIN
    SELECT en.course_role INTO v_role
    FROM public.enrollments AS en
    JOIN public.exams AS e ON e.course_id = en.course_id
    WHERE e.id = p_submission.exam_id AND en.user_id = p_actor_id;
    -- coalesce: with no enrollment v_role is NULL, and NOT NULL would let
    -- the caller through.
    IF NOT coalesce(
        v_role = 'instructor'
        OR (v_role = 'ta' AND (
            EXISTS (SELECT 1 FROM public.submission_graders AS sg
                    WHERE sg.submission_id = p_submission.id AND sg.grader_id = p_actor_id)
            OR EXISTS (SELECT 1 FROM public.exam_graders AS g
                       WHERE g.exam_id = p_submission.exam_id AND g.grader_id = p_actor_id))),
        false
    ) OR NOT p_submission.is_active OR NOT EXISTS (
        SELECT 1 FROM public.exam_assignments AS a
        WHERE a.exam_id = p_submission.exam_id
          AND a.student_id = p_submission.student_id
          AND a.status = 'active'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Preliminary grading is not permitted';
    END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_access(uuid, public.submissions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_access(uuid, public.submissions) TO service_role;

-- The job as the API returns it, or JSON null.
CREATE OR REPLACE FUNCTION public.viva_grading_job_json(p_job public.grading_jobs)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT CASE WHEN p_job.id IS NULL THEN 'null'::jsonb ELSE jsonb_build_object(
        'job_id', p_job.id::text,
        'submission_id', p_job.submission_id::text,
        'state', p_job.state,
        'reason', p_job.reason,
        'requested_at', to_char(p_job.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finished_at', to_char(p_job.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_job_json(public.grading_jobs) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_job_json(public.grading_jobs) TO service_role;

-- POST /StartPreliminaryGrading: returns {job, started}. started is false
-- when an existing queued, running or done job is returned unchanged.
CREATE OR REPLACE FUNCTION public.viva_grading_start(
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
    v_job public.grading_jobs%ROWTYPE;
    v_job_was varchar(20);
BEGIN
    SELECT u.is_active INTO v_active FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID is required';
    END IF;
    -- Locked first, like score saves and speaker swaps.
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    PERFORM public.viva_grading_access(p_actor_id, v_submission);
    IF EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are approved';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.transcripts AS t
                   WHERE t.submission_id = p_submission_id AND t.completed_at IS NOT NULL) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Transcript is not ready';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.rubric_criteria AS rc WHERE rc.exam_id = v_submission.exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Exam has no rubric';
    END IF;

    SELECT * INTO v_job FROM public.grading_jobs AS j WHERE j.submission_id = p_submission_id FOR UPDATE;
    v_job_was := v_job.state;
    IF FOUND AND v_job.state IN ('queued', 'running') THEN
        RETURN jsonb_build_object('job', public.viva_grading_job_json(v_job), 'started', false);
    END IF;
    -- A failed job, or a done one being graded again (re-grade). Earlier suggestions stay: the
    -- workspace offers each criterion's newest, and saved scores may point at the old rows.
    IF FOUND THEN
        UPDATE public.grading_jobs AS j
        SET state = 'queued', reason = NULL, attempts = 0, claimed_at = NULL,
            requested_by = p_actor_id, requested_at = now(), finished_at = NULL
        WHERE j.id = v_job.id
        RETURNING * INTO v_job;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, old_value, new_value)
        VALUES (p_actor_id, 'ai_grading.started', 'grading_job', v_job.id::text, p_submission_id,
                jsonb_build_object('state', v_job_was), jsonb_build_object('state', 'queued'));
    ELSE
        INSERT INTO public.grading_jobs (submission_id, requested_by)
        VALUES (p_submission_id, p_actor_id)
        RETURNING * INTO v_job;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, new_value)
        VALUES (p_actor_id, 'ai_grading.started', 'grading_job', v_job.id::text, p_submission_id,
                jsonb_build_object('state', 'queued'));
    END IF;
    RETURN jsonb_build_object('job', public.viva_grading_job_json(v_job), 'started', true);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_start(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_start(uuid, bigint) TO service_role;

-- GET /PreliminaryGrading: {job} for the submission, job null if none.
-- Reads are not audited.
CREATE OR REPLACE FUNCTION public.viva_grading_status(
    p_actor_id uuid,
    p_submission_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_submission public.submissions%ROWTYPE;
    v_job public.grading_jobs%ROWTYPE;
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
    PERFORM public.viva_grading_access(p_actor_id, v_submission);
    SELECT * INTO v_job FROM public.grading_jobs AS j WHERE j.submission_id = p_submission_id;
    RETURN jsonb_build_object('job', public.viva_grading_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_status(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_status(uuid, bigint) TO service_role;

-- The job with everything build_request and the reply checks need, or
-- JSON null: questions, rubric, and the submission's segments with their
-- speakers as they are now. viva_grading_claim returns it, and the API
-- reads it again when the result arrives, so a speaker swap during the ARC
-- call is seen by the citation checker (task 13.3).
CREATE OR REPLACE FUNCTION public.viva_grading_payload(p_job_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_job public.grading_jobs%ROWTYPE;
    v_exam_id bigint;
BEGIN
    SELECT * INTO v_job FROM public.grading_jobs AS j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        RETURN 'null'::jsonb;
    END IF;
    SELECT s.exam_id INTO v_exam_id FROM public.submissions AS s WHERE s.id = v_job.submission_id;
    RETURN jsonb_build_object(
        'job_id', v_job.id::text,
        'submission_id', v_job.submission_id::text,
        'state', v_job.state,
        'attempt', v_job.attempts,
        'questions', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'number', q.question_number, 'prompt', q.prompt, 'sample_answer', q.sample_answer)
                ORDER BY q.question_number)
            FROM public.questions AS q WHERE q.exam_id = v_exam_id), '[]'::jsonb),
        'criteria', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'criterion_id', rc.id::text, 'name', rc.name, 'description', rc.description,
                'max_points', trim_scale(rc.max_points)::text,
                'levels', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'label', rl.label, 'points', trim_scale(rl.points)::text, 'description', rl.description)
                        ORDER BY rl.points DESC, rl.id)
                    FROM public.rubric_levels AS rl WHERE rl.criterion_id = rc.id), '[]'::jsonb))
                ORDER BY rc.position)
            FROM public.rubric_criteria AS rc WHERE rc.exam_id = v_exam_id), '[]'::jsonb),
        'segments', coalesce((
            SELECT jsonb_agg(jsonb_build_object('segment_id', ts.id::text, 'speaker', ts.speaker, 'text', ts.text)
                ORDER BY ts.segment_no)
            FROM public.transcript_segments AS ts WHERE ts.submission_id = v_job.submission_id), '[]'::jsonb)
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_payload(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_payload(bigint) TO service_role;

-- POST /internal/grading/next: the oldest waiting job as
-- viva_grading_payload returns it, or JSON null. First closes jobs that can no longer
-- run: not_gradable, or gave_up after 3 claims. A running job whose claim
-- is older than p_lease_seconds is claimed again (the worker died); the
-- lease must cover the worker's ARC wait plus posting the result.
-- SKIP LOCKED keeps two claims from returning the same job.
CREATE OR REPLACE FUNCTION public.viva_grading_claim(
    p_lease_seconds integer DEFAULT 600
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_stale timestamptz := now() - make_interval(secs => greatest(coalesce(p_lease_seconds, 600), 60));
    v_job public.grading_jobs%ROWTYPE;
BEGIN
    WITH closed AS (
        UPDATE public.grading_jobs AS j
        SET state = 'failed', reason = 'not_gradable', finished_at = now()
        FROM public.submissions AS s
        WHERE s.id = j.submission_id
          AND j.state IN ('queued', 'running')
          AND (NOT s.is_active
               OR EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = s.exam_id)
               OR NOT EXISTS (SELECT 1 FROM public.exam_assignments AS a
                              WHERE a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'))
        RETURNING j.id, j.submission_id
    )
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    SELECT 'ai_grading.failed', 'grading_job', c.id::text, c.submission_id, jsonb_build_object('reason', 'not_gradable')
    FROM closed AS c;

    WITH gave_up AS (
        UPDATE public.grading_jobs AS j
        SET state = 'failed', reason = 'gave_up', finished_at = now()
        WHERE j.state = 'running' AND j.claimed_at < v_stale AND j.attempts >= 3
        RETURNING j.id, j.submission_id
    )
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id)
    SELECT 'ai_grading.gave_up', 'grading_job', g.id::text, g.submission_id FROM gave_up AS g;

    SELECT * INTO v_job
    FROM public.grading_jobs AS j
    WHERE j.state = 'queued' OR (j.state = 'running' AND j.claimed_at < v_stale)
    ORDER BY j.requested_at, j.id
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
    IF v_job.id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;

    UPDATE public.grading_jobs AS j
    SET state = 'running', attempts = j.attempts + 1, claimed_at = now()
    WHERE j.id = v_job.id
    RETURNING * INTO v_job;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('ai_grading.claimed', 'grading_job', v_job.id::text, v_job.submission_id,
            jsonb_build_object('attempt', v_job.attempts));

    RETURN public.viva_grading_payload(v_job.id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_claim(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_claim(integer) TO service_role;

-- POST /internal/grading/result with a checked reply: saves one suggestion
-- per rubric criterion and marks the job done. p_suggestions items:
-- {criterion_id: text, status: supported|unsupported|failed,
--  points: text|number|null, rationale: text|null, segment_ids: [text]}.
-- Returns {saved, job}: saved is false for a replay of a done job, and
-- for a job closed as not_gradable here. Errors: PT404 unknown job, PT409
-- a queued or failed job, PT422 a malformed list or a supported citation
-- that is not a student segment of this submission.
CREATE OR REPLACE FUNCTION public.viva_grading_complete(
    p_job_id bigint,
    p_model_name text,
    p_prompt_version text,
    p_suggestions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_submission_id bigint;
    v_submission public.submissions%ROWTYPE;
    v_job public.grading_jobs%ROWTYPE;
    v_ids jsonb;
BEGIN
    SELECT j.submission_id INTO v_submission_id FROM public.grading_jobs AS j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Grading job not found';
    END IF;
    -- Submission before job, the order viva_grading_start uses.
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = v_submission_id FOR UPDATE;
    SELECT * INTO v_job FROM public.grading_jobs AS j WHERE j.id = p_job_id FOR UPDATE;
    IF v_job.state = 'done' THEN
        RETURN jsonb_build_object('saved', false, 'job', public.viva_grading_job_json(v_job));
    END IF;
    IF v_job.state <> 'running' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grading job is not running';
    END IF;

    IF NOT v_submission.is_active
       OR EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        UPDATE public.grading_jobs AS j SET state = 'failed', reason = 'not_gradable', finished_at = now()
        WHERE j.id = p_job_id RETURNING * INTO v_job;
        INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
        VALUES ('ai_grading.failed', 'grading_job', p_job_id::text, v_submission_id,
                jsonb_build_object('reason', 'not_gradable', 'attempt', v_job.attempts));
        RETURN jsonb_build_object('saved', false, 'job', public.viva_grading_job_json(v_job));
    END IF;

    IF p_model_name IS NULL OR btrim(p_model_name) = '' OR length(p_model_name) > 120
       OR p_prompt_version IS NULL OR btrim(p_prompt_version) = '' OR length(p_prompt_version) > 40
       OR jsonb_typeof(p_suggestions) IS DISTINCT FROM 'array'
       -- Exactly one item per criterion of the exam.
       OR jsonb_array_length(p_suggestions) <> (SELECT count(*) FROM public.rubric_criteria AS rc
                                                WHERE rc.exam_id = v_submission.exam_id)
       OR EXISTS (
           SELECT 1 FROM jsonb_array_elements(p_suggestions) AS e
           -- CASE keeps each cast behind its type check.
           WHERE CASE WHEN jsonb_typeof(e) = 'object'
                       AND jsonb_typeof(e -> 'criterion_id') = 'string'
                       AND jsonb_typeof(e -> 'status') = 'string'
                       AND jsonb_typeof(coalesce(e -> 'rationale', 'null')) IN ('null', 'string')
                       AND jsonb_typeof(coalesce(e -> 'points', 'null')) IN ('null', 'string', 'number')
                       AND jsonb_typeof(coalesce(e -> 'segment_ids', '[]')) = 'array'
                  THEN NOT (
                      e ->> 'status' IN ('supported', 'unsupported', 'failed')
                      AND coalesce(length(e ->> 'rationale'), 0) <= 1000
                      AND jsonb_array_length(coalesce(e -> 'segment_ids', '[]')) <= 20
                      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(e -> 'segment_ids', '[]')) AS x
                                      WHERE jsonb_typeof(x) <> 'string' OR (x #>> '{}') !~ '^[1-9][0-9]{0,17}$')
                      -- Compared as text, so an out-of-range ID cannot fail a cast.
                      AND EXISTS (SELECT 1 FROM public.rubric_criteria AS rc
                                  WHERE rc.id::text = e ->> 'criterion_id' AND rc.exam_id = v_submission.exam_id)
                      AND CASE WHEN e ->> 'status' = 'supported'
                               -- Nested CASE: AND has no fixed order, so the cast waits for the pattern.
                               THEN CASE WHEN e ->> 'points' ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
                                         THEN (e ->> 'points')::numeric <= (SELECT rc.max_points FROM public.rubric_criteria AS rc
                                                                            WHERE rc.id::text = e ->> 'criterion_id')
                                         ELSE false END
                                    AND NOT EXISTS (
                                        SELECT 1 FROM jsonb_array_elements_text(coalesce(e -> 'segment_ids', '[]')) AS x(id)
                                        WHERE NOT EXISTS (SELECT 1 FROM public.transcript_segments AS ts
                                                          WHERE ts.id::text = x.id
                                                            AND ts.submission_id = v_submission_id
                                                            AND ts.speaker = 'student'))
                               ELSE e -> 'points' IS NULL OR e -> 'points' = 'null'::jsonb END)
                  ELSE true END)
       OR (SELECT count(DISTINCT e ->> 'criterion_id') FROM jsonb_array_elements(p_suggestions) AS e)
          <> jsonb_array_length(p_suggestions)
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_suggestions) AS e
                  WHERE jsonb_typeof(e -> 'segment_ids') = 'array'
                    AND (SELECT count(DISTINCT x) FROM jsonb_array_elements(e -> 'segment_ids') AS x)
                        <> jsonb_array_length(e -> 'segment_ids'))
    THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Suggestions are invalid for this submission';
    END IF;

    WITH items AS (
        SELECT (e ->> 'criterion_id')::bigint AS criterion_id, e ->> 'status' AS status,
               CASE WHEN e ->> 'status' = 'supported' THEN (e ->> 'points')::numeric END AS points,
               nullif(btrim(e ->> 'rationale'), '') AS rationale,
               CASE WHEN e ->> 'status' = 'supported' THEN coalesce(e -> 'segment_ids', '[]') ELSE '[]' END AS segment_ids,
               n
        FROM jsonb_array_elements(p_suggestions) WITH ORDINALITY AS t(e, n)
    ), saved AS (
        INSERT INTO public.ai_suggestions (submission_id, criterion_id, suggested_points, rationale, status, model_name, prompt_version)
        SELECT v_submission_id, i.criterion_id, i.points, i.rationale, i.status, btrim(p_model_name), btrim(p_prompt_version)
        FROM items AS i
        ORDER BY i.n
        RETURNING id, criterion_id, status
    ), cited AS (
        INSERT INTO public.ai_suggestion_citations (suggestion_id, submission_id, segment_id)
        SELECT sv.id, v_submission_id, x.id::bigint
        FROM saved AS sv
        JOIN items AS i ON i.criterion_id = sv.criterion_id
        CROSS JOIN LATERAL jsonb_array_elements_text(i.segment_ids) AS x(id)
        RETURNING 1
    )
    SELECT jsonb_build_object(
        'supported', count(*) FILTER (WHERE sv.status = 'supported'),
        'unsupported', count(*) FILTER (WHERE sv.status = 'unsupported'),
        'failed', count(*) FILTER (WHERE sv.status = 'failed'),
        'citations', (SELECT count(*) FROM cited),
        'suggestion_ids', jsonb_agg(sv.id::text ORDER BY sv.id))
    INTO v_ids
    FROM saved AS sv;

    UPDATE public.grading_jobs AS j SET state = 'done', reason = NULL, finished_at = now()
    WHERE j.id = p_job_id RETURNING * INTO v_job;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('ai_grading.completed', 'grading_job', p_job_id::text, v_submission_id,
            v_ids || jsonb_build_object('attempt', v_job.attempts, 'model_name', btrim(p_model_name),
                                        'prompt_version', btrim(p_prompt_version)));
    RETURN jsonb_build_object('saved', true, 'job', public.viva_grading_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_complete(bigint, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_complete(bigint, text, text, jsonb) TO service_role;

-- POST /internal/grading/result with an error, or a reply check_reply
-- rejected: marks a running job failed with p_reason (a lowercase code).
-- Returns {saved, job}; saved is false when the job already finished.
-- PT404 unknown job, PT409 a queued job, PT422 a bad reason.
CREATE OR REPLACE FUNCTION public.viva_grading_fail(
    p_job_id bigint,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_job public.grading_jobs%ROWTYPE;
BEGIN
    IF p_reason IS NULL OR p_reason !~ '^[a-z][a-z0-9_]{0,39}$' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A reason code is required';
    END IF;
    SELECT * INTO v_job FROM public.grading_jobs AS j WHERE j.id = p_job_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Grading job not found';
    END IF;
    IF v_job.state IN ('done', 'failed') THEN
        RETURN jsonb_build_object('saved', false, 'job', public.viva_grading_job_json(v_job));
    END IF;
    IF v_job.state <> 'running' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grading job is not running';
    END IF;
    UPDATE public.grading_jobs AS j SET state = 'failed', reason = p_reason, finished_at = now()
    WHERE j.id = p_job_id RETURNING * INTO v_job;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('ai_grading.failed', 'grading_job', p_job_id::text, v_job.submission_id,
            jsonb_build_object('reason', p_reason, 'attempt', v_job.attempts));
    RETURN jsonb_build_object('saved', true, 'job', public.viva_grading_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grading_fail(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grading_fail(bigint, text) TO service_role;

NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 30. SERVER-ONLY GRADER AGREEMENT
-- =====================================================================
-- viva_grader_agreement(p_actor_id, p_exam_id) backs GET /GraderAgreement
-- (task 20.3). An instructor of the exam's course checks how consistently
-- graders scored before approving grades; the API computes the statistics.
--
-- Same checks and codes as viva_grade_export, without the approval
-- requirement: PT401 inactive or missing account, PT422 bad exam ID, PT404
-- no exam, PT403 no instructor enrollment in the exam's course.
--
-- Returns the exam's criteria, and one pair per two graders who scored the
-- same criterion of the same submission (grader_a < grader_b), on active
-- submissions of actively assigned students. Both graders must have
-- finished, that is scored every criterion (viva_grader_finished, task
-- 20.4); a submission where only one has finished is left out. graders
-- lists only graders in a pair. Read-only: no audit row.
-- ---------------------------------------------------------------------

-- True when p_grader_id has a score on every criterion of the
-- submission's exam (false for an exam with no rubric). Task 20.4: a
-- submission counts in the agreement only when both graders of a pair
-- have finished. Section 31 uses it too.
CREATE OR REPLACE FUNCTION public.viva_grader_finished(p_submission_id bigint, p_grader_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT EXISTS (
               SELECT 1 FROM public.submissions AS s
               JOIN public.rubric_criteria AS rc ON rc.exam_id = s.exam_id
               WHERE s.id = p_submission_id)
       AND NOT EXISTS (
               SELECT 1 FROM public.submissions AS s
               JOIN public.rubric_criteria AS rc ON rc.exam_id = s.exam_id
               WHERE s.id = p_submission_id
                 AND NOT EXISTS (
                     SELECT 1 FROM public.criterion_scores AS cs
                     WHERE cs.submission_id = s.id
                       AND cs.criterion_id = rc.id
                       AND cs.grader_id = p_grader_id));
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grader_finished(bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grader_finished(bigint, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_grader_agreement(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_criteria jsonb;
    v_pairs jsonb;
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

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'instructor'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Grader agreement is not permitted';
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', rc.id::text,
               'name', rc.name,
               'max_points', trim_scale(rc.max_points)::text
           ) ORDER BY rc.position, rc.id), '[]'::jsonb)
    INTO v_criteria
    FROM public.rubric_criteria AS rc
    WHERE rc.exam_id = p_exam_id;

    WITH current_submissions AS (
        SELECT s.id
        FROM public.submissions AS s
        JOIN public.exam_assignments AS a
          ON a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'
        WHERE s.exam_id = p_exam_id
          AND s.is_active
    ), pairs AS (
        SELECT x.submission_id, x.criterion_id, rc.position,
               x.grader_id AS grader_a, y.grader_id AS grader_b,
               x.points AS points_a, y.points AS points_b
        FROM public.criterion_scores AS x
        JOIN public.criterion_scores AS y
          ON y.submission_id = x.submission_id
         AND y.criterion_id = x.criterion_id
         AND x.grader_id < y.grader_id
        JOIN public.rubric_criteria AS rc
          ON rc.id = x.criterion_id AND rc.exam_id = p_exam_id
        WHERE x.submission_id IN (SELECT cs.id FROM current_submissions AS cs)
          AND public.viva_grader_finished(x.submission_id, x.grader_id)
          AND public.viva_grader_finished(y.submission_id, y.grader_id)
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'submission_id', p.submission_id::text,
               'criterion_id', p.criterion_id::text,
               'grader_a', p.grader_a,
               'grader_b', p.grader_b,
               'points_a', trim_scale(p.points_a)::text,
               'points_b', trim_scale(p.points_b)::text
           ) ORDER BY p.submission_id, p.position, p.criterion_id, p.grader_a, p.grader_b), '[]'::jsonb),
           coalesce((
               SELECT jsonb_agg(jsonb_build_object(
                          'id', u.id,
                          'full_name', u.full_name,
                          'email', u.email
                      ) ORDER BY u.id)
               FROM public.users AS u
               WHERE u.id IN (SELECT q.grader_a FROM pairs AS q UNION SELECT q.grader_b FROM pairs AS q)
           ), '[]'::jsonb)
    INTO v_pairs, v_graders
    FROM pairs AS p;

    RETURN jsonb_build_object(
        'exam_id', p_exam_id::text,
        'criteria', v_criteria,
        'graders', v_graders,
        'pairs', v_pairs
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_grader_agreement(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_grader_agreement(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- 31. SERVER-ONLY DOUBLE GRADING READ
-- GET /DoubleGrading (task 20.2, contract: docs/api/double-grading-contract.md).
--
-- Every grader of a submission (submission_graders: the main grader and
-- any second graders, task 20.1) has their own criterion_scores rows, so
-- neither overwrites the other (section 6). This read returns them side
-- by side.
--
-- A grader has finished when they have scored every rubric criterion of
-- the exam (viva_grader_finished, section 30). A submission is complete
-- when it has a main and a second grader and every grader has finished.
--
-- Who may read, with the same submission checks as the score save
-- (section 21): an active submission by an actively rostered student,
-- read by
--   * an instructor of the exam's course, who sees every grader's scores;
--   * a TA of that course who is one of the submission's graders. An
--     exam_graders row alone is not enough (task 20.4).
-- Blind grading: a caller who is one of the submission's graders sees
-- only their own scores and intervals until the submission is complete;
-- the other graders are listed with hidden = true and scores and
-- intervals null. This includes an instructor who is a grader.
-- Graders whose claim was taken over are no longer in submission_graders
-- and are not listed.
--
-- PT401 inactive or missing account, PT422 bad submission ID, PT404 no
-- submission, PT403 everything else. Read-only: no audit row.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.viva_double_grading_read(p_actor_id uuid, p_submission_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_submission public.submissions%ROWTYPE;
    v_course_id bigint;
    v_role text;
    v_is_grader boolean;
    v_double boolean;
    v_complete boolean;
    v_criteria jsonb;
    v_graders jsonb;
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
    SELECT en.course_role INTO v_role
    FROM public.enrollments AS en
    WHERE en.course_id = v_course_id AND en.user_id = p_actor_id;
    v_is_grader := EXISTS (
        SELECT 1 FROM public.submission_graders AS sg
        WHERE sg.submission_id = p_submission_id AND sg.grader_id = p_actor_id);
    -- coalesce: with no enrollment v_role is NULL, and NOT NULL would let
    -- the caller through.
    IF NOT coalesce(v_role = 'instructor' OR (v_role = 'ta' AND v_is_grader), false)
       OR NOT v_submission.is_active
       OR NOT EXISTS (
           SELECT 1 FROM public.exam_assignments AS a
           WHERE a.exam_id = v_submission.exam_id
             AND a.student_id = v_submission.student_id
             AND a.status = 'active') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Double grading is not permitted';
    END IF;

    SELECT coalesce(count(*) >= 2 AND bool_or(sg.is_second_grader) AND bool_or(NOT sg.is_second_grader), false),
           coalesce(bool_and(public.viva_grader_finished(p_submission_id, sg.grader_id)), false)
    INTO v_double, v_complete
    FROM public.submission_graders AS sg
    WHERE sg.submission_id = p_submission_id;
    v_complete := v_double AND v_complete;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', rc.id::text,
               'name', rc.name,
               'max_points', trim_scale(rc.max_points)::text
           ) ORDER BY rc.position, rc.id), '[]'::jsonb)
    INTO v_criteria
    FROM public.rubric_criteria AS rc
    WHERE rc.exam_id = v_submission.exam_id;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'grader_id', sg.grader_id,
               'full_name', u.full_name,
               'email', u.email,
               'role', CASE WHEN sg.is_second_grader THEN 'second' ELSE 'main' END,
               'is_caller', sg.grader_id = p_actor_id,
               'finished', public.viva_grader_finished(p_submission_id, sg.grader_id),
               'hidden', h.hidden,
               'scores', CASE WHEN h.hidden THEN NULL ELSE coalesce((
                   SELECT jsonb_agg(jsonb_build_object(
                              'criterion_id', cs.criterion_id::text,
                              'points', trim_scale(cs.points)::text,
                              'decision', cs.decision,
                              'comment', cs.comment,
                              'ai_suggestion_id', cs.ai_suggestion_id::text,
                              'updated_at', to_char(cs.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                          ) ORDER BY rc.position, rc.id)
                   FROM public.criterion_scores AS cs
                   JOIN public.rubric_criteria AS rc
                     ON rc.id = cs.criterion_id AND rc.exam_id = v_submission.exam_id
                   WHERE cs.submission_id = p_submission_id AND cs.grader_id = sg.grader_id), '[]'::jsonb) END,
               'intervals', CASE WHEN h.hidden THEN NULL ELSE coalesce((
                   SELECT jsonb_agg(jsonb_build_object(
                              'start_ms', gi.start_ms,
                              'end_ms', gi.end_ms,
                              'criterion_id', gi.criterion_id::text,
                              'note', gi.note
                          ) ORDER BY gi.start_ms, gi.end_ms, gi.id)
                   FROM public.grader_intervals AS gi
                   WHERE gi.submission_id = p_submission_id AND gi.grader_id = sg.grader_id), '[]'::jsonb) END
           ) ORDER BY sg.is_second_grader, sg.assigned_at, sg.grader_id), '[]'::jsonb)
    INTO v_graders
    FROM public.submission_graders AS sg
    JOIN public.users AS u ON u.id = sg.grader_id
    CROSS JOIN LATERAL (
        SELECT v_is_grader AND sg.grader_id <> p_actor_id AND NOT v_complete AS hidden
    ) AS h
    WHERE sg.submission_id = p_submission_id;

    RETURN jsonb_build_object(
        'submission_id', p_submission_id::text,
        'exam_id', v_submission.exam_id::text,
        'double_graded', v_double,
        'complete', v_complete,
        'criteria', v_criteria,
        'graders', v_graders
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_double_grading_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_double_grading_read(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';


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


-- =====================================================================
-- 32. SERVER-ONLY ADMINISTRATION
-- Accounts, courses and course staff (docs/Roles and Permissions.pdf
-- §4.1, §5, §6.3, §6.4, §6.6; contract: docs/api/administration-contract.md).
--
-- Accounts, for an active admin (users.role = 'admin'):
--   viva_admin_users_list       GET /Users
--   viva_admin_user_check       the checks below, before the backend
--                               changes Supabase Auth
--   viva_admin_user_role_set    PUT /UpdateUserRole
--   viva_admin_user_active_set  PUT /DeactivateUser, PUT /ReactivateUser
-- The login token's role (app_metadata) and the ban live in Supabase Auth,
-- which only the backend can change, through the Admin API. The backend
-- calls viva_admin_user_check, changes Auth, then calls the setter, and
-- restores Auth if the setter fails, so auth.users and public.users never
-- disagree. An admin may not change or deactivate their own account, so
-- at least one active admin always remains. Course enrollments are not
-- touched: course roles are separate from the account role.
--
-- Courses:
--   viva_course_create        POST /Courses: an instructor account. The
--                             creator becomes the course instructor.
--   viva_admin_courses_list   GET /Courses: an admin; every course and
--                             its instructors.
--   viva_course_staff_read    GET /CourseStaff: a course instructor or
--                             an admin.
--   viva_course_staff_update  PUT /UpdateCourseStaff: a course instructor
--                             adds or removes TAs; an admin adds or
--                             removes co-instructors.
-- Staff rules: the account must exist and be active (PT404 otherwise, so
-- the instructor can ask them to sign up first); a student of the course
-- cannot be made staff (they may hold submissions there); a co-instructor
-- needs the instructor account role, so they can open instructor views;
-- a course keeps at least one instructor. Removing staff keeps every
-- score they entered and their submission_graders claims (an instructor
-- takes those over), and removes their exam_graders rows for exams whose
-- grades are not approved.
--
-- PT401 inactive or missing caller, PT403 not permitted, PT404 missing
-- record, PT409 conflict (fixed messages), PT422 invalid input. Every
-- change writes one audit row; an unchanged request writes none.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.viva_admin_actor(p_actor_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
BEGIN
    SELECT * INTO v_user FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_user.is_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF v_user.role <> 'admin' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Administration is not permitted';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_user_json(p_user public.users)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'user_id', p_user.id::text,
        'email', p_user.email,
        'full_name', NULLIF(btrim(p_user.full_name), ''),
        'role', p_user.role,
        'is_active', p_user.is_active,
        'created_at', to_char(p_user.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_users_list(p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_users jsonb;
    v_total bigint;
BEGIN
    PERFORM public.viva_admin_actor(p_actor_id);
    SELECT count(*) INTO v_total FROM public.users;
    SELECT COALESCE(jsonb_agg(public.viva_admin_user_json(u) ORDER BY lower(u.email), u.id), '[]'::jsonb)
    INTO v_users
    FROM (SELECT * FROM public.users ORDER BY lower(email), id LIMIT 1000) AS u;
    RETURN jsonb_build_object('users', v_users, 'truncated', v_total > 1000);
END;
$$;

-- Shared checks for a change to another account; returns it, locked.
CREATE OR REPLACE FUNCTION public.viva_admin_user_target(p_actor_id uuid, p_user_id uuid)
RETURNS public.users
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
BEGIN
    PERFORM public.viva_admin_actor(p_actor_id);
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A user ID is required';
    END IF;
    SELECT * INTO v_user FROM public.users AS u WHERE u.id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'User not found';
    END IF;
    IF p_user_id = p_actor_id THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'You cannot change your own account';
    END IF;
    RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_user_check(p_actor_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    RETURN public.viva_admin_user_json(public.viva_admin_user_target(p_actor_id, p_user_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_user_role_set(p_actor_id uuid, p_user_id uuid, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
BEGIN
    v_user := public.viva_admin_user_target(p_actor_id, p_user_id);
    IF p_role IS NULL OR p_role NOT IN ('student', 'instructor', 'admin') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Role must be student, instructor or admin';
    END IF;
    IF v_user.role = p_role THEN
        RETURN public.viva_admin_user_json(v_user);
    END IF;
    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, old_value, new_value)
    VALUES (p_actor_id, 'user.role_changed', 'user', p_user_id::text,
            jsonb_build_object('role', v_user.role), jsonb_build_object('role', p_role));
    UPDATE public.users SET role = p_role WHERE id = p_user_id RETURNING * INTO v_user;
    RETURN public.viva_admin_user_json(v_user);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_user_active_set(p_actor_id uuid, p_user_id uuid, p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
BEGIN
    v_user := public.viva_admin_user_target(p_actor_id, p_user_id);
    IF p_active IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Active must be true or false';
    END IF;
    IF v_user.is_active = p_active THEN
        RETURN public.viva_admin_user_json(v_user);
    END IF;
    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, old_value, new_value)
    VALUES (p_actor_id, CASE WHEN p_active THEN 'user.reactivated' ELSE 'user.deactivated' END, 'user', p_user_id::text,
            jsonb_build_object('is_active', v_user.is_active), jsonb_build_object('is_active', p_active));
    UPDATE public.users SET is_active = p_active WHERE id = p_user_id RETURNING * INTO v_user;
    RETURN public.viva_admin_user_json(v_user);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_course_json(p_course public.courses)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'course_id', p_course.id::text,
        'code', p_course.code,
        'title', p_course.title,
        'term', p_course.term,
        'section', p_course.section);
$$;

CREATE OR REPLACE FUNCTION public.viva_course_create(
    p_actor_id uuid,
    p_code text,
    p_title text,
    p_term text,
    p_section text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_actor public.users%ROWTYPE;
    v_code text := btrim(p_code);
    v_title text := btrim(p_title);
    v_term text := btrim(p_term);
    v_section text := COALESCE(NULLIF(btrim(p_section), ''), '001');
    v_course public.courses%ROWTYPE;
BEGIN
    SELECT * INTO v_actor FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_actor.is_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF v_actor.role <> 'instructor' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Only instructors can create courses';
    END IF;
    IF COALESCE(length(v_code), 0) NOT BETWEEN 1 AND 40 OR COALESCE(length(v_title), 0) NOT BETWEEN 1 AND 255
       OR COALESCE(length(v_term), 0) NOT BETWEEN 1 AND 40 OR length(v_section) > 20 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Course code, title, term and section are invalid';
    END IF;
    INSERT INTO public.courses (code, title, term, section, created_by)
    VALUES (v_code, v_title, v_term, v_section, p_actor_id)
    ON CONFLICT (code, term, section) DO NOTHING
    RETURNING * INTO v_course;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'A course with this code, term and section already exists';
    END IF;
    INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES (v_course.id, p_actor_id, 'instructor');
    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, new_value)
    VALUES (p_actor_id, 'course.created', 'course', v_course.id::text, public.viva_course_json(v_course));
    RETURN public.viva_course_json(v_course);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_course_staff_json(p_course_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT public.viva_course_json(c) || jsonb_build_object('staff', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                   'user_id', u.id::text,
                   'email', u.email,
                   'full_name', NULLIF(btrim(u.full_name), ''),
                   'course_role', en.course_role,
                   'is_active', u.is_active)
               ORDER BY en.course_role = 'ta', lower(u.email), u.id)
        FROM public.enrollments AS en
        JOIN public.users AS u ON u.id = en.user_id
        WHERE en.course_id = c.id AND en.course_role IN ('instructor', 'ta')), '[]'::jsonb))
    FROM public.courses AS c
    WHERE c.id = p_course_id;
$$;

CREATE OR REPLACE FUNCTION public.viva_admin_courses_list(p_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_courses jsonb;
    v_total bigint;
BEGIN
    PERFORM public.viva_admin_actor(p_actor_id);
    SELECT count(*) INTO v_total FROM public.courses;
    SELECT COALESCE(jsonb_agg(public.viva_course_json(c) || jsonb_build_object('instructors', COALESCE((
               SELECT jsonb_agg(jsonb_build_object('user_id', u.id::text, 'email', u.email,
                                                   'full_name', NULLIF(btrim(u.full_name), ''))
                                ORDER BY lower(u.email), u.id)
               FROM public.enrollments AS en
               JOIN public.users AS u ON u.id = en.user_id
               WHERE en.course_id = c.id AND en.course_role = 'instructor'), '[]'::jsonb))
           ORDER BY c.term, c.code, c.section, c.id), '[]'::jsonb)
    INTO v_courses
    FROM (SELECT * FROM public.courses ORDER BY term, code, section, id LIMIT 1000) AS c;
    RETURN jsonb_build_object('courses', v_courses, 'truncated', v_total > 1000);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_course_staff_read(p_actor_id uuid, p_course_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_actor public.users%ROWTYPE;
BEGIN
    SELECT * INTO v_actor FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_actor.is_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_course_id IS NULL OR p_course_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive course ID is required';
    END IF;
    PERFORM 1 FROM public.courses AS c WHERE c.id = p_course_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Course not found';
    END IF;
    IF v_actor.role <> 'admin' AND NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = p_course_id AND en.user_id = p_actor_id AND en.course_role = 'instructor') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Course staff access is not permitted';
    END IF;
    RETURN public.viva_course_staff_json(p_course_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.viva_course_staff_update(
    p_actor_id uuid,
    p_course_id bigint,
    p_email text,
    p_course_role text,
    p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_actor public.users%ROWTYPE;
    v_target public.users%ROWTYPE;
    v_email text := lower(btrim(p_email));
    v_current text;
    v_removed integer;
BEGIN
    SELECT * INTO v_actor FROM public.users AS u WHERE u.id = p_actor_id;
    IF NOT FOUND OR v_actor.is_active IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_course_id IS NULL OR p_course_id <= 0 OR p_course_role IS NULL OR p_course_role NOT IN ('ta', 'instructor')
       OR p_action IS NULL OR p_action NOT IN ('add', 'remove') OR COALESCE(length(v_email), 0) NOT BETWEEN 3 AND 320 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Course, email, course role and action are invalid';
    END IF;
    -- Lock the course so concurrent staff changes (the last instructor) are serialized.
    PERFORM 1 FROM public.courses AS c WHERE c.id = p_course_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Course not found';
    END IF;
    -- TAs: the course instructor. Co-instructors: an admin (roles §4.1).
    IF NOT ((p_course_role = 'ta' AND EXISTS (
               SELECT 1 FROM public.enrollments AS en
               WHERE en.course_id = p_course_id AND en.user_id = p_actor_id AND en.course_role = 'instructor'))
            OR (p_course_role = 'instructor' AND v_actor.role = 'admin')) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Course staff change is not permitted';
    END IF;

    SELECT * INTO v_target FROM public.users AS u WHERE lower(u.email) = v_email FOR UPDATE;
    IF FOUND THEN
        SELECT en.course_role INTO v_current FROM public.enrollments AS en
        WHERE en.course_id = p_course_id AND en.user_id = v_target.id FOR UPDATE;
    END IF;

    IF p_action = 'add' THEN
        IF v_target.id IS NULL OR v_target.is_active IS NOT TRUE THEN
            RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'No active account uses this email';
        END IF;
        IF v_current = p_course_role THEN
            RETURN public.viva_course_staff_json(p_course_id);
        END IF;
        IF v_current = 'student' THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'This person is a student in this course';
        END IF;
        IF v_current = 'instructor' THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'This person is already an instructor of this course';
        END IF;
        IF p_course_role = 'instructor' AND v_target.role <> 'instructor' THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'A co-instructor needs the instructor account role';
        END IF;
        -- v_current is NULL (new) or 'ta' (a TA becoming co-instructor).
        INSERT INTO public.enrollments (course_id, user_id, course_role)
        VALUES (p_course_id, v_target.id, p_course_role)
        ON CONFLICT (course_id, user_id) DO UPDATE SET course_role = EXCLUDED.course_role;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, old_value, new_value)
        VALUES (p_actor_id, 'course.staff_added', 'course', p_course_id::text,
                CASE WHEN v_current IS NULL THEN NULL ELSE jsonb_build_object('course_role', v_current) END,
                jsonb_build_object('user_id', v_target.id::text, 'email', v_target.email, 'course_role', p_course_role));
    ELSE
        IF v_current IS DISTINCT FROM p_course_role THEN
            RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'This person is not on the course staff';
        END IF;
        IF p_course_role = 'instructor' AND (
            SELECT count(*) FROM public.enrollments AS en
            WHERE en.course_id = p_course_id AND en.course_role = 'instructor') <= 1 THEN
            RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'A course must keep at least one instructor';
        END IF;
        DELETE FROM public.enrollments AS en WHERE en.course_id = p_course_id AND en.user_id = v_target.id;
        -- Scores and submission claims stay; only open grader assignments go.
        DELETE FROM public.exam_graders AS g
        USING public.exams AS e
        WHERE g.exam_id = e.id AND e.course_id = p_course_id AND g.grader_id = v_target.id
          AND NOT EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = e.id);
        GET DIAGNOSTICS v_removed = ROW_COUNT;
        INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, old_value, new_value)
        VALUES (p_actor_id, 'course.staff_removed', 'course', p_course_id::text,
                jsonb_build_object('user_id', v_target.id::text, 'email', v_target.email, 'course_role', v_current),
                jsonb_build_object('exam_graders_removed', v_removed));
    END IF;
    RETURN public.viva_course_staff_json(p_course_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.viva_admin_actor(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_user_json(public.users) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_users_list(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_user_target(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_user_check(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_user_role_set(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_user_active_set(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_course_json(public.courses) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_course_create(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_course_staff_json(bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_admin_courses_list(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_course_staff_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.viva_course_staff_update(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_admin_actor(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_user_json(public.users) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_users_list(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_user_target(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_user_check(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_user_role_set(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_user_active_set(uuid, uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_course_json(public.courses) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_course_create(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_course_staff_json(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_admin_courses_list(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_course_staff_read(uuid, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.viva_course_staff_update(uuid, bigint, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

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

-- =====================================================================
-- 34. SERVER-ONLY EXAM STATISTICS
-- =====================================================================
-- viva_exam_statistics(p_actor_id, p_exam_id): the dashboard numbers for
-- one exam (task 17.1), in one call for the dashboard API (task 17.2).
--
-- Same checks and codes as viva_grader_agreement: PT401 inactive or
-- missing account, PT422 bad exam ID, PT404 no exam, PT403 no instructor
-- enrollment in the exam's course (so a TA gets PT403).
--
-- Which grades count, the same rules as the export (section 20) without
-- requiring approval:
--   * current submissions: active submissions of actively assigned
--     students;
--   * graded: a current submission whose main grader (submission_graders
--     with is_second_grader = FALSE) has scored every criterion of the
--     exam's rubric. Only the main grader's scores count; second graders
--     and graders before a take-over are left out. An exam with no rubric
--     has no graded submissions.
--
-- Parts of the reply:
--   summary       rostered, submitted and graded counts, whether grades
--                 are approved, and the mean, median, minimum, maximum
--                 and population standard deviation of graded totals.
--   distribution  graded totals in ten bands of percent of points
--                 possible (0-10, ..., 90-100; 100% is in the last band).
--   criteria      per rubric criterion: graded count, mean, minimum and
--                 maximum, and the mean as a percent of max_points.
--   review_time   the main grader's time_spent_ms on score saves (audit
--                 rows score.*, section 21) per graded submission:
--                 submissions with any time recorded, total, mean and
--                 median. Saves with no time recorded are left out.
--   ai_assist     main-grader scores on graded submissions: how many had
--                 a supported AI suggestion for that criterion, how many
--                 started from one (ai_suggestion_id), and of those how
--                 many were accepted, overridden or annotated, and the
--                 mean absolute gap between suggested and final points.
--   students      every actively assigned student with their current
--                 submission (if any), whether it is graded, and the
--                 graded total.
--
-- Nothing graded is not an error: counts are 0, statistics are null and
-- distribution is empty. Points are decimal text without trailing zeros;
-- means, medians and standard deviations are rounded to 2 places and
-- percents to 1. Read-only: no audit row.
-- ---------------------------------------------------------------------

-- Review time reads audit rows by submission.
CREATE INDEX IF NOT EXISTS idx_audit_submission
    ON public.audit_logs (submission_id) WHERE submission_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.viva_exam_statistics(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_criteria integer;
    v_points numeric;
    v_approved boolean;
    v_result jsonb;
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

    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.user_id = p_actor_id
          AND en.course_role = 'instructor'
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Exam statistics are not permitted';
    END IF;

    SELECT count(*), coalesce(sum(rc.max_points), 0) INTO v_criteria, v_points
    FROM public.rubric_criteria AS rc
    WHERE rc.exam_id = p_exam_id;
    v_approved := EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = p_exam_id);

    WITH roster AS (
        SELECT a.student_id
        FROM public.exam_assignments AS a
        WHERE a.exam_id = p_exam_id AND a.status = 'active'
    ), current_submissions AS (
        SELECT s.id, s.student_id, s.status,
               (SELECT sg.grader_id FROM public.submission_graders AS sg
                WHERE sg.submission_id = s.id AND NOT sg.is_second_grader) AS main_grader
        FROM public.submissions AS s
        JOIN roster AS r ON r.student_id = s.student_id
        WHERE s.exam_id = p_exam_id AND s.is_active
    ), main_scores AS (
        SELECT cs.submission_id, cs.criterion_id, cs.points, cs.decision, cs.ai_suggestion_id
        FROM current_submissions AS c
        JOIN public.criterion_scores AS cs
          ON cs.submission_id = c.id AND cs.grader_id = c.main_grader
        JOIN public.rubric_criteria AS rc
          ON rc.id = cs.criterion_id AND rc.exam_id = p_exam_id
    ), graded AS (
        SELECT ms.submission_id, sum(ms.points) AS total
        FROM main_scores AS ms
        GROUP BY ms.submission_id
        HAVING v_criteria > 0 AND count(DISTINCT ms.criterion_id) = v_criteria
    ), graded_scores AS (
        SELECT ms.*
        FROM main_scores AS ms
        WHERE ms.submission_id IN (SELECT g.submission_id FROM graded AS g)
    ), timed AS (
        SELECT al.submission_id, sum(al.time_spent_ms) AS spent_ms
        FROM public.audit_logs AS al
        JOIN current_submissions AS c ON c.id = al.submission_id
        WHERE al.submission_id IN (SELECT g.submission_id FROM graded AS g)
          AND al.actor_user_id = c.main_grader
          AND al.action LIKE 'score.%'
          AND al.time_spent_ms IS NOT NULL
        GROUP BY al.submission_id
    ), bands AS (
        SELECT least(floor(g.total * 10 / v_points), 9)::integer AS band, count(*) AS students
        FROM graded AS g
        GROUP BY 1
    )
    SELECT jsonb_build_object(
        'exam_id', p_exam_id::text,
        'course_id', v_exam.course_id::text,
        'title', v_exam.title,
        'points_possible', trim_scale(v_points)::text,
        'summary', (
            SELECT jsonb_build_object(
                'rostered', (SELECT count(*) FROM roster),
                'submitted', (SELECT count(*) FROM current_submissions),
                'graded', count(*),
                'approved', v_approved,
                'mean', trim_scale(round(avg(g.total), 2))::text,
                'median', trim_scale(round((percentile_cont(0.5) WITHIN GROUP (ORDER BY g.total))::numeric, 2))::text,
                'min', trim_scale(min(g.total))::text,
                'max', trim_scale(max(g.total))::text,
                'std_dev', trim_scale(round(stddev_pop(g.total), 2))::text)
            FROM graded AS g),
        'distribution', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'from_percent', n * 10,
                       'to_percent', n * 10 + 10,
                       'students', coalesce(b.students, 0)) ORDER BY n)
            FROM generate_series(0, 9) AS n
            LEFT JOIN bands AS b ON b.band = n
            WHERE EXISTS (SELECT 1 FROM graded)), '[]'::jsonb),
        'criteria', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', rc.id::text,
                       'position', rc.position,
                       'name', rc.name,
                       'max_points', trim_scale(rc.max_points)::text,
                       'graded', st.graded,
                       'mean', trim_scale(round(st.mean, 2))::text,
                       'mean_percent', trim_scale(round(st.mean * 100 / rc.max_points, 1))::text,
                       'min', trim_scale(st.min)::text,
                       'max', trim_scale(st.max)::text) ORDER BY rc.position, rc.id)
            FROM public.rubric_criteria AS rc
            CROSS JOIN LATERAL (
                SELECT count(gs.points) AS graded, avg(gs.points) AS mean, min(gs.points) AS min, max(gs.points) AS max
                FROM graded_scores AS gs
                WHERE gs.criterion_id = rc.id) AS st
            WHERE rc.exam_id = p_exam_id), '[]'::jsonb),
        'review_time', (
            SELECT jsonb_build_object(
                'submissions', count(*),
                'total_ms', coalesce(sum(t.spent_ms), 0),
                'mean_ms', round(avg(t.spent_ms)),
                'median_ms', round((percentile_cont(0.5) WITHIN GROUP (ORDER BY t.spent_ms))::numeric))
            FROM timed AS t),
        'ai_assist', (
            SELECT jsonb_build_object(
                'scores', count(*),
                'with_suggestion_available', count(*) FILTER (WHERE EXISTS (
                    SELECT 1 FROM public.ai_suggestions AS ai
                    WHERE ai.submission_id = gs.submission_id
                      AND ai.criterion_id = gs.criterion_id
                      AND ai.status = 'supported')),
                'started_from_suggestion', count(gs.ai_suggestion_id),
                'accepted', count(gs.ai_suggestion_id) FILTER (WHERE gs.decision = 'accepted'),
                'overridden', count(gs.ai_suggestion_id) FILTER (WHERE gs.decision = 'overridden'),
                'annotated', count(gs.ai_suggestion_id) FILTER (WHERE gs.decision = 'annotated'),
                'mean_abs_difference', trim_scale(round(avg(abs(gs.points - ai.suggested_points)), 2))::text)
            FROM graded_scores AS gs
            LEFT JOIN public.ai_suggestions AS ai ON ai.id = gs.ai_suggestion_id),
        'students', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'student_id', u.id,
                       'full_name', u.full_name,
                       'email', u.email,
                       'submission_id', c.id::text,
                       'status', c.status,
                       'graded', g.submission_id IS NOT NULL,
                       'score', trim_scale(g.total)::text) ORDER BY u.email COLLATE "C")
            FROM roster AS r
            JOIN public.users AS u ON u.id = r.student_id
            LEFT JOIN current_submissions AS c ON c.student_id = r.student_id
            LEFT JOIN graded AS g ON g.submission_id = c.id), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_exam_statistics(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_exam_statistics(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- 35. SERVER-ONLY TA DRIFT READ
-- GET /TaDrift (task 20.6, contract: docs/api/ta-drift-contract.md).
--
-- A TA's average on a criterion is compared with the course instructors'
-- average over the submissions each of them scored. This function returns
-- the counts and totals; the backend computes the averages and decides
-- whether the gap is an alert, so the threshold lives in one place.
--
-- Which scores count: every saved criterion score (finished or not, so a
-- TA can correct early) on active submissions of actively rostered
-- students, as in section 30. Instructor scores are those of graders
-- enrolled as 'instructor' in the exam's course; TA scores those of
-- graders enrolled as 'ta'.
--
-- Access: a course instructor sees every TA who scored the exam or is one
-- of its graders; a TA of the course sees only themselves (even with no
-- scores yet). Anyone else gets PT403.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.viva_ta_drift_read(
    p_actor_id uuid,
    p_exam_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_active boolean;
    v_exam public.exams%ROWTYPE;
    v_role text;
    v_criteria jsonb;
    v_instructors jsonb;
    v_tas jsonb;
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
    SELECT * INTO v_exam FROM public.exams AS e WHERE e.id = p_exam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Exam not found';
    END IF;
    SELECT en.course_role INTO v_role
    FROM public.enrollments AS en
    WHERE en.course_id = v_exam.course_id
      AND en.user_id = p_actor_id
      AND en.course_role IN ('instructor', 'ta');
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'TA drift is not permitted';
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', rc.id::text,
               'name', rc.name,
               'max_points', trim_scale(rc.max_points)::text
           ) ORDER BY rc.position, rc.id), '[]'::jsonb)
    INTO v_criteria
    FROM public.rubric_criteria AS rc
    WHERE rc.exam_id = p_exam_id;

    WITH current_submissions AS (
        SELECT s.id
        FROM public.submissions AS s
        JOIN public.exam_assignments AS a
          ON a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'
        WHERE s.exam_id = p_exam_id
          AND s.is_active
    ), scores AS (
        SELECT cs.grader_id, en.course_role, cs.criterion_id, rc.position, cs.points
        FROM public.criterion_scores AS cs
        JOIN public.rubric_criteria AS rc
          ON rc.id = cs.criterion_id AND rc.exam_id = p_exam_id
        JOIN public.enrollments AS en
          ON en.course_id = v_exam.course_id AND en.user_id = cs.grader_id
         AND en.course_role IN ('instructor', 'ta')
        WHERE cs.submission_id IN (SELECT c.id FROM current_submissions AS c)
    ), totals AS (
        SELECT sc.grader_id, sc.course_role, sc.criterion_id, min(sc.position) AS position,
               count(*) AS scores, sum(sc.points) AS total
        FROM scores AS sc
        GROUP BY sc.grader_id, sc.course_role, sc.criterion_id
    ), shown_tas AS (
        -- An instructor sees every TA who scored or grades the exam; a TA sees only themselves.
        SELECT en.user_id
        FROM public.enrollments AS en
        WHERE en.course_id = v_exam.course_id
          AND en.course_role = 'ta'
          AND CASE WHEN v_role = 'ta' THEN en.user_id = p_actor_id
                   ELSE en.user_id IN (SELECT t.grader_id FROM totals AS t WHERE t.course_role = 'ta')
                        OR EXISTS (SELECT 1 FROM public.exam_graders AS g
                                   WHERE g.exam_id = p_exam_id AND g.grader_id = en.user_id)
              END
    )
    SELECT
        coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'criterion_id', i.criterion_id::text,
                       'scores', i.scores,
                       'total', trim_scale(i.total)::text
                   ) ORDER BY i.position, i.criterion_id)
            FROM (
                SELECT t.criterion_id, min(t.position) AS position, sum(t.scores) AS scores, sum(t.total) AS total
                FROM totals AS t
                WHERE t.course_role = 'instructor'
                GROUP BY t.criterion_id
            ) AS i
        ), '[]'::jsonb),
        coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', u.id,
                       'full_name', u.full_name,
                       'email', u.email,
                       'criteria', coalesce((
                           SELECT jsonb_agg(jsonb_build_object(
                                      'criterion_id', t.criterion_id::text,
                                      'scores', t.scores,
                                      'total', trim_scale(t.total)::text
                                  ) ORDER BY t.position, t.criterion_id)
                           FROM totals AS t
                           WHERE t.grader_id = u.id AND t.course_role = 'ta'
                       ), '[]'::jsonb)
                   ) ORDER BY lower(coalesce(u.full_name, u.email)), u.email COLLATE "C", u.id)
            FROM public.users AS u
            WHERE u.id IN (SELECT st.user_id FROM shown_tas AS st)
        ), '[]'::jsonb)
    INTO v_instructors, v_tas;

    RETURN jsonb_build_object(
        'exam_id', p_exam_id::text,
        'viewer_role', v_role,
        'criteria', v_criteria,
        'instructors', v_instructors,
        'tas', v_tas
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_ta_drift_read(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_ta_drift_read(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Draft-summary review and submission comments (task 19.3)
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

-- =====================================================================
-- 36. SERVER-ONLY STUDENT FEEDBACK
-- GET /Feedback (task 16.1, contract: docs/api/feedback-contract.md).
--
-- Only the submission's own student may read it: an active account with
-- course role 'student' in the exam's course and an active roster entry
-- (docs/Roles and Permissions.pdf §4.4, "Own, after approval"). Staff are
-- refused like everyone else. Checks stop at the first failure: caller
-- active (PT401), valid ID (PT422), submission exists (PT404), owner
-- (PT403).
--
-- Before approval (no grade_approvals row for the exam, or the submission
-- is not active or not 'approved': the export counts only active ones) the
-- reply is only the IDs and approved = false. After approval it adds, per rubric
-- criterion in position order, the main grader's score and comment (the
-- same scores the export in section 20 totals) and the start of that
-- grader's earliest marked interval for the criterion. A missing main
-- grader or score fails with PT409 rather than show a partial grade.
-- storage.video_key is for the backend to sign; it never reaches the client.
-- =====================================================================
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

-- =====================================================================
-- 37. SERVER-ONLY DRAFT SUMMARY JOBS
-- Task 19.2 (Rahil Desai); contract: docs/api/draft-summary-contract.md.
-- Apply after the task 19.3 block above (grading_summary_drafts).
--
-- A grader asks for a draft feedback summary (viva_summary_start). The CS
-- Launch grading worker claims the job through the API
-- (viva_summary_claim); the API builds the ARC request from the grader's
-- scores, comments and cited student segments, adds the draft total, and
-- saves the checked text as a new grading_summary_drafts row
-- (viva_summary_complete). Task 19.3 reviews the newest draft.
--
-- summary_jobs: one row per submission, with the states of section 29's
-- grading_jobs. Starting again returns a queued or running job unchanged;
-- a done or failed job is queued again (the newest draft wins in 19.3).
--
-- Who may start or read a job: the rule of viva_summary_review (a course
-- instructor, or the submission's primary TA; never a second grader), on
-- an active submission by an actively rostered student. Start also needs
-- a score for every rubric criterion and an exam whose grades are not
-- approved.
--
-- Scores: for each criterion the newest score by anyone who is not a
-- second grader on the submission.
--
-- Audit rows: summary.requested (the grader), summary.drafted (draft ID),
-- summary.failed (reason) and summary.gave_up. Worker steps have no actor.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.summary_jobs (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id BIGINT NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
    requested_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
    state         VARCHAR(20) NOT NULL DEFAULT 'queued'
                  CHECK (state IN ('queued', 'running', 'done', 'failed')),
    reason        VARCHAR(40),
    attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    claimed_at    TIMESTAMPTZ,
    requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    CHECK ((state = 'failed') = (reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_summary_jobs_waiting
    ON public.summary_jobs (requested_at, id) WHERE state IN ('queued', 'running');
ALTER TABLE public.summary_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.summary_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.summary_jobs TO service_role;
COMMENT ON TABLE public.summary_jobs IS 'Draft feedback summary requests, one per submission (section 36)';

-- PT401 or PT403 unless the caller may draft a summary (see above).
CREATE OR REPLACE FUNCTION public.viva_summary_access(p_actor_id uuid, p_submission public.submissions)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = p_actor_id AND u.is_active) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF NOT p_submission.is_active OR EXISTS (
        SELECT 1 FROM public.submission_graders AS sg
        WHERE sg.submission_id = p_submission.id AND sg.grader_id = p_actor_id AND sg.is_second_grader
    ) OR NOT EXISTS (
        SELECT 1 FROM public.exam_assignments AS a
        JOIN public.exams AS e ON e.id = a.exam_id
        JOIN public.enrollments AS en ON en.course_id = e.course_id AND en.user_id = p_actor_id
        WHERE a.exam_id = p_submission.exam_id AND a.student_id = p_submission.student_id AND a.status = 'active'
          AND (en.course_role = 'instructor' OR (en.course_role = 'ta' AND EXISTS (
              SELECT 1 FROM public.submission_graders AS g
              WHERE g.submission_id = p_submission.id AND g.grader_id = p_actor_id AND NOT g.is_second_grader)))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'Draft summary is not permitted';
    END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_access(uuid, public.submissions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_access(uuid, public.submissions) TO service_role;

CREATE OR REPLACE FUNCTION public.viva_summary_job_json(p_job public.summary_jobs)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT CASE WHEN p_job.id IS NULL THEN 'null'::jsonb ELSE jsonb_build_object(
        'job_id', p_job.id::text,
        'submission_id', p_job.submission_id::text,
        'state', p_job.state,
        'reason', p_job.reason,
        'requested_at', to_char(p_job.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'finished_at', to_char(p_job.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_job_json(public.summary_jobs) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_job_json(public.summary_jobs) TO service_role;

-- POST /StartDraftSummary: {job, started}.
CREATE OR REPLACE FUNCTION public.viva_summary_start(p_actor_id uuid, p_submission_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_submission public.submissions%ROWTYPE;
    v_job public.summary_jobs%ROWTYPE;
    v_was varchar(20);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = p_actor_id AND u.is_active) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID is required';
    END IF;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    PERFORM public.viva_summary_access(p_actor_id, v_submission);
    IF v_submission.status = 'approved'
       OR EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Grades for this exam are approved';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.rubric_criteria AS rc WHERE rc.exam_id = v_submission.exam_id)
       OR EXISTS (
        SELECT 1 FROM public.rubric_criteria AS rc
        WHERE rc.exam_id = v_submission.exam_id AND NOT EXISTS (
            SELECT 1 FROM public.criterion_scores AS cs
            WHERE cs.submission_id = v_submission.id AND cs.criterion_id = rc.id
              AND NOT EXISTS (SELECT 1 FROM public.submission_graders AS sg
                              WHERE sg.submission_id = cs.submission_id AND sg.grader_id = cs.grader_id AND sg.is_second_grader))) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Score every criterion first';
    END IF;

    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.submission_id = p_submission_id FOR UPDATE;
    v_was := v_job.state;
    IF FOUND AND v_job.state IN ('queued', 'running') THEN
        RETURN jsonb_build_object('job', public.viva_summary_job_json(v_job), 'started', false);
    END IF;
    IF FOUND THEN
        UPDATE public.summary_jobs AS j
        SET state = 'queued', reason = NULL, attempts = 0, claimed_at = NULL,
            requested_by = p_actor_id, requested_at = now(), finished_at = NULL
        WHERE j.id = v_job.id
        RETURNING * INTO v_job;
    ELSE
        INSERT INTO public.summary_jobs (submission_id, requested_by)
        VALUES (p_submission_id, p_actor_id)
        RETURNING * INTO v_job;
    END IF;
    INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, submission_id, old_value, new_value)
    VALUES (p_actor_id, 'summary.requested', 'summary_job', v_job.id::text, p_submission_id,
            CASE WHEN v_was IS NOT NULL THEN jsonb_build_object('state', v_was) END, jsonb_build_object('state', 'queued'));
    RETURN jsonb_build_object('job', public.viva_summary_job_json(v_job), 'started', true);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_start(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_start(uuid, bigint) TO service_role;

-- GET /DraftSummary: {job}, job null before the first start. Not audited.
CREATE OR REPLACE FUNCTION public.viva_summary_status(p_actor_id uuid, p_submission_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_submission public.submissions%ROWTYPE;
    v_job public.summary_jobs%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = p_actor_id AND u.is_active) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT401', MESSAGE = 'Account is inactive or missing';
    END IF;
    IF p_submission_id IS NULL OR p_submission_id <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A positive submission ID is required';
    END IF;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = p_submission_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Submission not found';
    END IF;
    PERFORM public.viva_summary_access(p_actor_id, v_submission);
    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.submission_id = p_submission_id;
    RETURN jsonb_build_object('job', public.viva_summary_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_status(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_status(uuid, bigint) TO service_role;

-- The job with what the summary prompt needs, or JSON null: each rubric
-- criterion in order with the newest primary score (points null if none),
-- its comment, and the student segments its accepted AI suggestion cited.
CREATE OR REPLACE FUNCTION public.viva_summary_payload(p_job_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_job public.summary_jobs%ROWTYPE;
    v_exam_id bigint;
BEGIN
    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        RETURN 'null'::jsonb;
    END IF;
    SELECT s.exam_id INTO v_exam_id FROM public.submissions AS s WHERE s.id = v_job.submission_id;
    RETURN jsonb_build_object(
        'job_id', v_job.id::text,
        'submission_id', v_job.submission_id::text,
        'state', v_job.state,
        'attempt', v_job.attempts,
        'criteria', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'name', rc.name, 'description', rc.description, 'max_points', trim_scale(rc.max_points)::text,
                'points', trim_scale(sc.points)::text, 'decision', sc.decision, 'comment', sc.comment,
                'evidence', coalesce((
                    SELECT jsonb_agg(ts.text ORDER BY ts.segment_no)
                    FROM public.ai_suggestion_citations AS c
                    JOIN public.transcript_segments AS ts ON ts.id = c.segment_id AND ts.submission_id = c.submission_id
                    WHERE c.suggestion_id = sc.ai_suggestion_id AND c.submission_id = v_job.submission_id
                      AND ts.speaker = 'student'), '[]'::jsonb))
                ORDER BY rc.position)
            FROM public.rubric_criteria AS rc
            LEFT JOIN LATERAL (
                SELECT cs.points, cs.decision, cs.comment, cs.ai_suggestion_id
                FROM public.criterion_scores AS cs
                WHERE cs.submission_id = v_job.submission_id AND cs.criterion_id = rc.id
                  AND NOT EXISTS (SELECT 1 FROM public.submission_graders AS sg
                                  WHERE sg.submission_id = cs.submission_id AND sg.grader_id = cs.grader_id AND sg.is_second_grader)
                ORDER BY cs.updated_at DESC, cs.id DESC
                LIMIT 1
            ) AS sc ON true
            WHERE rc.exam_id = v_exam_id), '[]'::jsonb)
    );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_payload(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_payload(bigint) TO service_role;

-- POST /internal/summary/next: the oldest waiting job as
-- viva_summary_payload returns it, or JSON null. Same lease, not_gradable
-- and gave_up rules as viva_grading_claim.
CREATE OR REPLACE FUNCTION public.viva_summary_claim(p_lease_seconds integer DEFAULT 600)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_stale timestamptz := now() - make_interval(secs => greatest(coalesce(p_lease_seconds, 600), 60));
    v_job public.summary_jobs%ROWTYPE;
BEGIN
    WITH closed AS (
        UPDATE public.summary_jobs AS j
        SET state = 'failed', reason = 'not_gradable', finished_at = now()
        FROM public.submissions AS s
        WHERE s.id = j.submission_id
          AND j.state IN ('queued', 'running')
          AND (NOT s.is_active OR s.status = 'approved'
               OR EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = s.exam_id)
               OR NOT EXISTS (SELECT 1 FROM public.exam_assignments AS a
                              WHERE a.exam_id = s.exam_id AND a.student_id = s.student_id AND a.status = 'active'))
        RETURNING j.id, j.submission_id
    )
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    SELECT 'summary.failed', 'summary_job', c.id::text, c.submission_id, jsonb_build_object('reason', 'not_gradable')
    FROM closed AS c;

    WITH gave_up AS (
        UPDATE public.summary_jobs AS j
        SET state = 'failed', reason = 'gave_up', finished_at = now()
        WHERE j.state = 'running' AND j.claimed_at < v_stale AND j.attempts >= 3
        RETURNING j.id, j.submission_id
    )
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id)
    SELECT 'summary.gave_up', 'summary_job', g.id::text, g.submission_id FROM gave_up AS g;

    SELECT * INTO v_job
    FROM public.summary_jobs AS j
    WHERE j.state = 'queued' OR (j.state = 'running' AND j.claimed_at < v_stale)
    ORDER BY j.requested_at, j.id
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
    IF v_job.id IS NULL THEN
        RETURN 'null'::jsonb;
    END IF;
    UPDATE public.summary_jobs AS j
    SET state = 'running', attempts = j.attempts + 1, claimed_at = now()
    WHERE j.id = v_job.id;
    RETURN public.viva_summary_payload(v_job.id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_claim(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_claim(integer) TO service_role;

-- POST /internal/summary/result with checked text: a new draft for 19.3,
-- and the job becomes done. A done job is a replay (saved false). If the
-- submission was replaced or its exam approved while ARC ran, the job
-- fails with not_gradable and nothing is saved. Locks exam, submission,
-- then job, as viva_summary_review and viva_summary_start do.
CREATE OR REPLACE FUNCTION public.viva_summary_complete(p_job_id bigint, p_text text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_job public.summary_jobs%ROWTYPE;
    v_submission public.submissions%ROWTYPE;
    v_draft_id bigint;
BEGIN
    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Summary job not found';
    END IF;
    PERFORM 1 FROM public.exams AS e
    WHERE e.id = (SELECT s.exam_id FROM public.submissions AS s WHERE s.id = v_job.submission_id) FOR UPDATE;
    SELECT * INTO v_submission FROM public.submissions AS s WHERE s.id = v_job.submission_id FOR UPDATE;
    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.id = p_job_id FOR UPDATE;
    IF v_job.state = 'done' THEN
        RETURN jsonb_build_object('saved', false, 'job', public.viva_summary_job_json(v_job));
    END IF;
    IF v_job.state <> 'running' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Summary job is not running';
    END IF;
    IF p_text IS NULL OR btrim(p_text) = '' OR length(p_text) > 4000 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Draft text is invalid';
    END IF;
    IF NOT v_submission.is_active OR v_submission.status = 'approved'
       OR EXISTS (SELECT 1 FROM public.grade_approvals AS ga WHERE ga.exam_id = v_submission.exam_id) THEN
        UPDATE public.summary_jobs AS j SET state = 'failed', reason = 'not_gradable', finished_at = now()
        WHERE j.id = p_job_id RETURNING * INTO v_job;
        INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
        VALUES ('summary.failed', 'summary_job', p_job_id::text, v_job.submission_id, jsonb_build_object('reason', 'not_gradable'));
        RETURN jsonb_build_object('saved', false, 'job', public.viva_summary_job_json(v_job));
    END IF;
    INSERT INTO public.grading_summary_drafts (submission_id, original_text)
    VALUES (v_job.submission_id, p_text)
    RETURNING id INTO v_draft_id;
    UPDATE public.summary_jobs AS j SET state = 'done', finished_at = now()
    WHERE j.id = p_job_id RETURNING * INTO v_job;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('summary.drafted', 'summary_job', p_job_id::text, v_job.submission_id,
            jsonb_build_object('draft_id', v_draft_id::text, 'attempt', v_job.attempts));
    RETURN jsonb_build_object('saved', true, 'job', public.viva_summary_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_complete(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_complete(bigint, text) TO service_role;

-- POST /internal/summary/result with a reason code.
CREATE OR REPLACE FUNCTION public.viva_summary_fail(p_job_id bigint, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_job public.summary_jobs%ROWTYPE;
BEGIN
    IF p_reason IS NULL OR p_reason !~ '^[a-z][a-z0-9_]{0,39}$' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'A reason code is required';
    END IF;
    SELECT * INTO v_job FROM public.summary_jobs AS j WHERE j.id = p_job_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Summary job not found';
    END IF;
    IF v_job.state IN ('done', 'failed') THEN
        RETURN jsonb_build_object('saved', false, 'job', public.viva_summary_job_json(v_job));
    END IF;
    IF v_job.state <> 'running' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Summary job is not running';
    END IF;
    UPDATE public.summary_jobs AS j SET state = 'failed', reason = p_reason, finished_at = now()
    WHERE j.id = p_job_id RETURNING * INTO v_job;
    INSERT INTO public.audit_logs (action, target_type, target_id, submission_id, new_value)
    VALUES ('summary.failed', 'summary_job', p_job_id::text, v_job.submission_id,
            jsonb_build_object('reason', p_reason, 'attempt', v_job.attempts));
    RETURN jsonb_build_object('saved', true, 'job', public.viva_summary_job_json(v_job));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.viva_summary_fail(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viva_summary_fail(bigint, text) TO service_role;
NOTIFY pgrst, 'reload schema';
