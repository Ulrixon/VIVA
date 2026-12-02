/**
 * Preliminary grading jobs (section 29, task 13.2 slice B, audit rows for
 * task 12.5) in real PostgreSQL/WASM.
 * From database/, run npm ci followed by npm test with Node >=22.22.3.
 * All identities and records below are synthetic; no hosted service is called.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, before, beforeEach, describe, it } from 'node:test'

const modulePath = process.env.VIVA_PGLITE_MODULE
if (modulePath && !isAbsolute(modulePath)) {
  throw new Error('VIVA_PGLITE_MODULE must be an absolute module path when supplied')
}
const { PGlite } = await import(modulePath ? pathToFileURL(modulePath).href : '@electric-sql/pglite')
const db = new PGlite()

const uid = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const actor = {
  instructor: uid(1),
  taGrader: uid(3),
  taOther: uid(4),
  foreignInstructor: uid(6),
  inactive: uid(8),
  taBySubmission: uid(10),
  studentA: uid(11),
  studentB: uid(12),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { open: '9223372036854775500', approved: '9223372036854775501', other: '9223372036854775502', empty: '9223372036854775503' }
const submission = { a: '4001', b: '4002', aOld: '4003', approved: '4005', noRubric: '4006', missing: '4999' }
const criterion = {}
const segment = {}

const FUNCTIONS = [
  'public.viva_grading_start(uuid, bigint)', 'public.viva_grading_status(uuid, bigint)',
  'public.viva_grading_claim(integer)', 'public.viva_grading_complete(bigint, text, text, jsonb)',
  'public.viva_grading_fail(bigint, text)', 'public.viva_grading_access(uuid, public.submissions)',
  'public.viva_grading_job_json(public.grading_jobs)', 'public.viva_grading_payload(bigint)',
]

async function call(sql, params) {
  const { rows } = await db.query(sql, params)
  return rows[0].result
}
const start = (caller = actor.instructor, submissionId = submission.a) =>
  call('SELECT public.viva_grading_start($1::uuid, $2::bigint) AS result', [caller, submissionId])
const status = (caller = actor.instructor, submissionId = submission.a) =>
  call('SELECT public.viva_grading_status($1::uuid, $2::bigint) AS result', [caller, submissionId])
const claim = (lease = 600) => call('SELECT public.viva_grading_claim($1) AS result', [lease])
const complete = (jobId, suggestions, model = 'gpt-oss-120b', version = '13.1-v1') =>
  call('SELECT public.viva_grading_complete($1::bigint, $2, $3, $4::jsonb) AS result', [jobId, model, version, JSON.stringify(suggestions)])
const fail = (jobId, reason) => call('SELECT public.viva_grading_fail($1::bigint, $2) AS result', [jobId, reason])

async function expectSqlState(code, action, message) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(action, error => {
      assert.equal(error.code, code)
      if (message) assert.equal(error.message, message)
      return true
    })
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
  }
}

async function audit(action) {
  const { rows } = await db.query(
    'SELECT actor_user_id, target_id, submission_id::text, old_value, new_value FROM public.audit_logs WHERE action = $1 ORDER BY id', [action])
  return rows
}

// A supported suggestion for each criterion, citing student segments.
function reply(fields = {}) {
  return [
    { criterion_id: criterion.content, status: 'supported', points: '8', rationale: ' Explains LIFO. ', segment_ids: [segment.student1, segment.student2] },
    { criterion_id: criterion.delivery, status: 'supported', points: 4, rationale: 'Clear.', segment_ids: [] },
  ].map((item, index) => ({ ...item, ...(fields[index] ?? {}) }))
}

async function running() {
  const started = await start()
  await claim()
  return started.job.job_id
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text NOT NULL,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      email_confirmed_at timestamptz
    );
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
  `)
  const schema = await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8')
  await db.exec(schema)
  // Section 29 is applied on its own to existing databases, so rerunning it must stay safe.
  const section29 = schema.indexOf('-- 29. SERVER-ONLY PRELIMINARY GRADING JOBS')
  assert.ok(section29 > 0)
  await db.exec(schema.slice(section29))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name.toLowerCase()}@vt.edu`])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.foreignInstructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.instructor],
  )
  for (const id of Object.values(exam)) {
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`, [id, course.own, actor.instructor])
  }
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taGrader', 'ta'], ['taOther', 'ta'],
    ['taBySubmission', 'ta'], ['studentA', 'student'], ['studentB', 'student']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  for (const [examId, grader] of [[exam.open, actor.taGrader], [exam.other, actor.taOther]]) {
    await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [examId, grader])
  }
  for (const [examId, student] of [[exam.open, actor.studentA], [exam.open, actor.studentB], [exam.approved, actor.studentA], [exam.empty, actor.studentA]]) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
  for (const [id, examId, student, active] of [
    [submission.aOld, exam.open, actor.studentA, false], [submission.a, exam.open, actor.studentA, true],
    [submission.b, exam.open, actor.studentB, true], [submission.approved, exam.approved, actor.studentA, true],
    [submission.noRubric, exam.empty, actor.studentA, true],
  ]) {
    await db.query(
      `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`, [id, examId, student, `synthetic/videos/${id}.webm`, active])
  }
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id) VALUES ($1::bigint, $2::uuid)', [submission.b, actor.taBySubmission])
  for (const [name, examId, max, position] of [['content', exam.open, 10, 1], ['delivery', exam.open, 5, 2], ['approvedExam', exam.approved, 5, 1]]) {
    const { rows } = await db.query('INSERT INTO public.rubric_criteria (exam_id, position, name, description, max_points) VALUES ($1::bigint, $2, $3, $4, $5) RETURNING id::text',
      [examId, position, name, `Synthetic ${name}`, max])
    criterion[name] = rows[0].id
  }
  for (const [label, points] of [['Weak', 2], ['Strong', 4]]) {
    await db.query('INSERT INTO public.rubric_levels (criterion_id, label, points) VALUES ($1::bigint, $2, $3)', [criterion.delivery, label, points])
  }
  for (const [number, prompt] of [[2, 'Give a use.'], [1, 'What is a stack?']]) {
    await db.query("INSERT INTO public.questions (exam_id, question_number, prompt, sample_answer) VALUES ($1::bigint, $2, $3, 'Synthetic answer')", [exam.open, number, prompt])
  }
  // Transcripts: A and the approved and no-rubric submissions are ready; B has none.
  for (const id of [submission.a, submission.approved, submission.noRubric]) {
    await db.query("INSERT INTO public.transcripts (submission_id, full_text, attempts, completed_at) VALUES ($1::bigint, 'synthetic', 1, now())", [id])
  }
  for (const [name, submissionId, no, speaker, text] of [
    ['examiner1', submission.a, 1, 'examiner', 'What is a stack?'], ['student1', submission.a, 2, 'student', 'Last in, first out.'],
    ['student2', submission.a, 3, 'student', 'Undo uses one.'], ['unknown1', submission.a, 4, 'unknown', 'Noise.'],
    ['otherSubmission', submission.approved, 1, 'student', 'Another answer.'],
  ]) {
    const { rows } = await db.query(
      `INSERT INTO public.transcript_segments (submission_id, segment_no, start_ms, end_ms, raw_speaker, speaker, text)
       VALUES ($1::bigint, $2, $3, $4, 'A', $5, $6) RETURNING id::text`, [submissionId, no, no * 1000, no * 1000 + 900, speaker, text])
    segment[name] = rows[0].id
  }
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('grading jobs: privileges', () => {
  it('functions are executable by service_role only', async () => {
    for (const fn of FUNCTIONS) {
      const { rows } = await db.query(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [fn])
      assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true }, fn)
    }
  })

  it('browsers cannot read the job table', async () => {
    const { rows } = await db.query(
      `SELECT has_table_privilege('anon', 'public.grading_jobs', 'SELECT') AS anon,
              has_table_privilege('authenticated', 'public.grading_jobs', 'SELECT') AS authenticated,
              (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.grading_jobs'::regclass) AS rls`)
    assert.deepEqual(rows[0], { anon: false, authenticated: false, rls: true })
  })
})

describe('grading jobs: start and status', () => {
  it('queues one job and audits who started it', async () => {
    const result = await start()
    assert.equal(result.started, true)
    assert.equal(result.job.state, 'queued')
    assert.equal(result.job.reason, null)
    assert.deepEqual(await audit('ai_grading.started'), [{
      actor_user_id: actor.instructor, target_id: result.job.job_id, submission_id: submission.a,
      old_value: null, new_value: { state: 'queued' },
    }])
    assert.deepEqual((await status()).job, result.job)
  })

  it('returns a queued or running job unchanged, with no new audit row', async () => {
    await start()
    assert.equal((await start(actor.taGrader)).started, false)
    await claim()
    const again = await start()
    assert.equal(again.started, false)
    assert.equal(again.job.state, 'running')
    assert.equal((await audit('ai_grading.started')).length, 1)
  })

  it('queues a done job again (re-grade), keeps its earlier suggestions, and audits the restart', async () => {
    const first = await start()
    await claim()
    await complete(first.job.job_id, reply())
    const kept = await call('SELECT count(*)::int AS result FROM public.ai_suggestions WHERE submission_id = $1', [submission.a])
    const again = await start(actor.taGrader)
    assert.equal(again.started, true)
    assert.deepEqual([again.job.job_id, again.job.state, again.job.reason, again.job.finished_at], [first.job.job_id, 'queued', null, null])
    assert.deepEqual(await call('SELECT count(*)::int AS result FROM public.ai_suggestions WHERE submission_id = $1', [submission.a]), kept)
    assert.deepEqual((await audit('ai_grading.started')).at(-1), {
      actor_user_id: actor.taGrader, target_id: first.job.job_id, submission_id: submission.a,
      old_value: { state: 'done' }, new_value: { state: 'queued' },
    })
  })

  it('lets an assigned TA start, by exam or by submission', async () => {
    assert.equal((await start(actor.taGrader)).started, true)
    await db.query("UPDATE public.transcripts SET completed_at = now() WHERE submission_id = $1::bigint", [submission.a])
    await db.query("INSERT INTO public.transcripts (submission_id, attempts, completed_at) VALUES ($1::bigint, 1, now())", [submission.b])
    assert.equal((await start(actor.taBySubmission, submission.b)).started, true)
  })

  it('refuses everyone else with 403, and status follows the same rule', async () => {
    for (const caller of [actor.taOther, actor.foreignInstructor, actor.studentA, actor.taBySubmission]) {
      await expectSqlState('PT403', () => start(caller), 'Preliminary grading is not permitted')
      await expectSqlState('PT403', () => status(caller), 'Preliminary grading is not permitted')
    }
    await expectSqlState('PT403', () => start(actor.instructor, submission.aOld))
  })

  it('maps the other refusals', async () => {
    await expectSqlState('PT401', () => start(actor.inactive))
    await expectSqlState('PT401', () => status(actor.missing))
    await expectSqlState('PT422', () => start(actor.instructor, '0'))
    await expectSqlState('PT404', () => start(actor.instructor, submission.missing))
    await expectSqlState('PT409', () => start(actor.instructor, submission.approved), 'Grades for this exam are approved')
    await db.query("INSERT INTO public.transcripts (submission_id, attempts) VALUES ($1::bigint, 1)", [submission.b])
    await expectSqlState('PT409', () => start(actor.instructor, submission.b), 'Transcript is not ready')
    await expectSqlState('PT409', () => start(actor.instructor, submission.noRubric), 'Exam has no rubric')
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.grading_jobs')).rows[0].n, 0)
  })

  it('status is null before any job', async () => {
    assert.deepEqual(await status(), { job: null })
  })
})

describe('grading jobs: claim', () => {
  it('returns the oldest job with what build_request needs, once', async () => {
    const { job } = await start()
    const claimed = await claim()
    assert.equal(claimed.job_id, job.job_id)
    assert.equal(claimed.submission_id, submission.a)
    assert.equal(claimed.attempt, 1)
    assert.equal(claimed.state, 'running')
    assert.deepEqual(claimed.questions, [
      { number: 1, prompt: 'What is a stack?', sample_answer: 'Synthetic answer' },
      { number: 2, prompt: 'Give a use.', sample_answer: 'Synthetic answer' },
    ])
    assert.deepEqual(claimed.criteria, [
      { criterion_id: criterion.content, name: 'content', description: 'Synthetic content', max_points: '10', levels: [] },
      { criterion_id: criterion.delivery, name: 'delivery', description: 'Synthetic delivery', max_points: '5', levels: [
        { label: 'Strong', points: '4', description: null }, { label: 'Weak', points: '2', description: null }] },
    ])
    assert.deepEqual(claimed.segments.map(s => [s.segment_id, s.speaker]), [
      [segment.examiner1, 'examiner'], [segment.student1, 'student'], [segment.student2, 'student'], [segment.unknown1, 'unknown']])
    assert.equal((await status()).job.state, 'running')
    assert.equal(await claim(), null)
    assert.deepEqual((await audit('ai_grading.claimed')).map(r => [r.actor_user_id, r.new_value]), [[null, { attempt: 1 }]])
  })

  it('the payload shows current speakers when read again, and null for an unknown job', async () => {
    const { job } = await start()
    await claim()
    await db.query("UPDATE public.transcript_segments SET speaker = 'examiner' WHERE id = $1::bigint", [segment.student1])
    const again = await call('SELECT public.viva_grading_payload($1::bigint) AS result', [job.job_id])
    assert.equal(again.segments.find(s => s.segment_id === segment.student1).speaker, 'examiner')
    assert.equal(again.state, 'running')
    assert.equal(await call('SELECT public.viva_grading_payload(987654) AS result'), null)
  })

  it('claims a job again after the lease, and gives up after 3 claims', async () => {
    await start()
    for (const attempt of [1, 2, 3]) {
      assert.equal((await claim()).attempt, attempt)
      await db.query("UPDATE public.grading_jobs SET claimed_at = now() - interval '11 minutes'")
    }
    assert.equal(await claim(), null)
    const { job } = await status()
    assert.deepEqual([job.state, job.reason], ['failed', 'gave_up'])
    assert.equal((await audit('ai_grading.gave_up')).length, 1)
  })

  it('closes a job whose submission was replaced or whose exam was approved', async () => {
    await start()
    await db.query('UPDATE public.submissions SET is_active = false WHERE id = $1::bigint', [submission.a])
    assert.equal(await claim(), null)
    const { rows } = await db.query('SELECT state, reason FROM public.grading_jobs')
    assert.deepEqual(rows, [{ state: 'failed', reason: 'not_gradable' }])
    assert.deepEqual((await audit('ai_grading.failed'))[0].new_value, { reason: 'not_gradable' })
  })
})

describe('grading jobs: complete', () => {
  it('saves one suggestion per criterion with its citations and audits the result', async () => {
    const jobId = await running()
    const result = await complete(jobId, reply({ 1: { status: 'unsupported', points: null, segment_ids: ['123456'] } }))
    assert.equal(result.saved, true)
    assert.equal(result.job.state, 'done')
    const { rows } = await db.query(
      `SELECT ai.criterion_id::text, ai.status, ai.suggested_points::text AS points, ai.rationale, ai.model_name, ai.prompt_version,
              coalesce((SELECT array_agg(c.segment_id::text ORDER BY c.segment_id) FROM public.ai_suggestion_citations AS c
                        WHERE c.suggestion_id = ai.id), '{}') AS cited
       FROM public.ai_suggestions AS ai ORDER BY ai.id`)
    assert.deepEqual(rows, [
      { criterion_id: criterion.content, status: 'supported', points: '8.00', rationale: 'Explains LIFO.', model_name: 'gpt-oss-120b',
        prompt_version: '13.1-v1', cited: [segment.student1, segment.student2] },
      { criterion_id: criterion.delivery, status: 'unsupported', points: null, rationale: 'Clear.', model_name: 'gpt-oss-120b',
        prompt_version: '13.1-v1', cited: [] },
    ])
    const [row] = await audit('ai_grading.completed')
    assert.equal(row.actor_user_id, null)
    assert.equal(row.target_id, jobId)
    assert.deepEqual({ ...row.new_value, suggestion_ids: row.new_value.suggestion_ids.length }, {
      supported: 1, unsupported: 1, failed: 0, citations: 2, suggestion_ids: 2, attempt: 1, model_name: 'gpt-oss-120b', prompt_version: '13.1-v1' })
  })

  it('treats a replay of a done job as saved: false', async () => {
    const jobId = await running()
    await complete(jobId, reply())
    const again = await complete(jobId, reply())
    assert.equal(again.saved, false)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.ai_suggestions')).rows[0].n, 2)
    assert.equal((await audit('ai_grading.completed')).length, 1)
  })

  it('rejects supported citations that are fake, from another submission, or not student speech', async () => {
    const jobId = await running()
    for (const id of ['999999', segment.otherSubmission, segment.examiner1, segment.unknown1]) {
      await expectSqlState('PT422', () => complete(jobId, reply({ 0: { segment_ids: [segment.student1, id] } })),
        'Suggestions are invalid for this submission')
    }
    assert.equal((await status()).job.state, 'running')
  })

  it('checks the citation against the speaker labels at save time', async () => {
    const jobId = await running()
    await db.query("UPDATE public.transcript_segments SET speaker = 'examiner' WHERE id = $1::bigint", [segment.student2])
    await expectSqlState('PT422', () => complete(jobId, reply()))
  })

  it('rejects a malformed suggestion list', async () => {
    const jobId = await running()
    for (const bad of [
      reply().slice(0, 1), [...reply(), reply()[0]], reply({ 1: { criterion_id: criterion.content } }),
      reply({ 0: { criterion_id: criterion.approvedExam } }), reply({ 0: { status: 'maybe' } }),
      reply({ 0: { points: '10.01' } }), reply({ 0: { points: '-1' } }), reply({ 0: { points: 'abc' } }), reply({ 0: { points: null } }),
      reply({ 1: { status: 'failed', points: '1' } }), reply({ 0: { segment_ids: [segment.student1, segment.student1] } }),
      reply({ 0: { segment_ids: [Number(segment.student1)] } }), reply({ 0: { rationale: 'x'.repeat(1001) } }),
      reply({ 0: { segment_ids: Array.from({ length: 21 }, (_, i) => String(i + 1)) } }), { criteria: [] },
    ]) {
      await expectSqlState('PT422', () => complete(jobId, bad), 'Suggestions are invalid for this submission')
    }
    await expectSqlState('PT422', () => complete(jobId, reply(), ' '))
    await expectSqlState('PT422', () => complete(jobId, reply(), 'gpt-oss-120b', 'x'.repeat(41)))
  })

  it('refuses unknown and not-running jobs', async () => {
    await expectSqlState('PT404', () => complete('987654', reply()), 'Grading job not found')
    const { job } = await start()
    await expectSqlState('PT409', () => complete(job.job_id, reply()), 'Grading job is not running')
  })

  it('closes the job instead of saving when the submission was replaced meanwhile', async () => {
    const jobId = await running()
    await db.query('UPDATE public.submissions SET is_active = false WHERE id = $1::bigint', [submission.a])
    const result = await complete(jobId, reply())
    assert.deepEqual([result.saved, result.job.state, result.job.reason], [false, 'failed', 'not_gradable'])
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.ai_suggestions')).rows[0].n, 0)
  })
})

describe('grading jobs: fail and restart', () => {
  it('records the reason, and a replay changes nothing', async () => {
    const jobId = await running()
    const result = await fail(jobId, 'arc_timeout')
    assert.deepEqual([result.saved, result.job.state, result.job.reason], [true, 'failed', 'arc_timeout'])
    assert.equal((await fail(jobId, 'arc_unreachable')).saved, false)
    assert.deepEqual((await audit('ai_grading.failed')).map(r => r.new_value), [{ reason: 'arc_timeout', attempt: 1 }])
  })

  it('refuses a bad reason, an unknown job and a queued job', async () => {
    const { job } = await start()
    for (const reason of [null, '', 'ARC timeout', 'x'.repeat(41)]) {
      await expectSqlState('PT422', () => fail(job.job_id, reason), 'A reason code is required')
    }
    await expectSqlState('PT404', () => fail('987654', 'arc_timeout'))
    await expectSqlState('PT409', () => fail(job.job_id, 'arc_timeout'))
  })

  it('queues a failed job again on start and audits the restart', async () => {
    const jobId = await running()
    await fail(jobId, 'arc_http_500')
    const result = await start(actor.taGrader)
    assert.equal(result.started, true)
    assert.deepEqual([result.job.job_id, result.job.state, result.job.reason, result.job.finished_at], [jobId, 'queued', null, null])
    const rows = await audit('ai_grading.started')
    assert.deepEqual(rows.at(-1), {
      actor_user_id: actor.taGrader, target_id: jobId, submission_id: submission.a,
      old_value: { state: 'failed' }, new_value: { state: 'queued' },
    })
    assert.equal((await claim()).attempt, 1)
  })
})

// Task 19.4: Pre-grade class (19.1) calls start for every submission of an exam, and an
// instructor may click it again or a TA may start the same submission meanwhile.
describe('grading jobs: pre-grade class (task 19.4)', () => {
  const jobs = async () => (await db.query(
    'SELECT submission_id::text, count(*)::int AS n FROM public.grading_jobs GROUP BY submission_id ORDER BY submission_id')).rows

  it('a second run over the class creates no duplicate jobs, audit rows or claims', async () => {
    await db.query('INSERT INTO public.transcripts (submission_id, attempts, completed_at) VALUES ($1::bigint, 1, now())', [submission.b])
    const first = [await start(actor.instructor, submission.a), await start(actor.instructor, submission.b)]
    assert.deepEqual(first.map(r => r.started), [true, true])
    const second = [await start(actor.instructor, submission.a), await start(actor.taBySubmission, submission.b)]
    assert.deepEqual(second.map(r => [r.started, r.job.state]), [[false, 'queued'], [false, 'queued']])
    assert.deepEqual(second.map(r => r.job.job_id), first.map(r => r.job.job_id))
    assert.deepEqual(await jobs(), [{ submission_id: submission.a, n: 1 }, { submission_id: submission.b, n: 1 }])
    assert.equal((await audit('ai_grading.started')).length, 2)
    // The worker takes each job once, oldest first, then finds nothing.
    assert.deepEqual([(await claim()).submission_id, (await claim()).submission_id, await claim()], [submission.a, submission.b, null])
  })

  it('a run while the worker is grading leaves the running job alone', async () => {
    const jobId = await running()
    const again = await start()
    assert.deepEqual([again.started, again.job.job_id, again.job.state], [false, jobId, 'running'])
    assert.equal(await claim(), null)
    assert.equal((await complete(jobId, reply())).saved, true)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.ai_suggestions')).rows[0].n, 2)
  })

  it('a reply that leaves a criterion unscored saves nothing and the job keeps running', async () => {
    const jobId = await running()
    for (const partial of [reply().slice(0, 1), reply().slice(1)]) {
      await expectSqlState('PT422', () => complete(jobId, partial), 'Suggestions are invalid for this submission')
    }
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.ai_suggestions')).rows[0].n, 0)
    assert.equal((await audit('ai_grading.completed')).length, 0)
    assert.equal((await status()).job.state, 'running')
    assert.equal((await complete(jobId, reply())).saved, true)
  })

  it('a reply the API could not check is saved as failed suggestions with no score', async () => {
    const jobId = await running()
    const failed = [criterion.content, criterion.delivery].map(id => ({ criterion_id: id, status: 'failed', points: null, rationale: null, segment_ids: [] }))
    const result = await complete(jobId, failed)
    assert.deepEqual([result.saved, result.job.state], [true, 'done'])
    const { rows } = await db.query('SELECT status, suggested_points FROM public.ai_suggestions ORDER BY id')
    assert.deepEqual(rows, [{ status: 'failed', suggested_points: null }, { status: 'failed', suggested_points: null }])
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.ai_suggestion_citations')).rows[0].n, 0)
    assert.deepEqual((await audit('ai_grading.completed'))[0].new_value.failed, 2)
  })
})
