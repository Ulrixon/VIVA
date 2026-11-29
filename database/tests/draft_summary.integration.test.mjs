/**
 * Draft summary jobs (section 36, task 19.2) in real PostgreSQL/WASM.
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
const actor = { instructor: uid(1), ta: uid(3), second: uid(4), otherTa: uid(5), inactive: uid(8), student: uid(11), studentB: uid(12) }
const course = '9007199254740993'
const exam = { open: '9223372036854775500', approved: '9223372036854775501' }
const submission = { a: '4001', partial: '4002', approved: '4005', missing: '4999' }
const criterion = {}
const segment = {}

const FUNCTIONS = [
  'public.viva_summary_start(uuid, bigint)', 'public.viva_summary_status(uuid, bigint)',
  'public.viva_summary_claim(integer)', 'public.viva_summary_payload(bigint)',
  'public.viva_summary_complete(bigint, text)', 'public.viva_summary_fail(bigint, text)',
  'public.viva_summary_access(uuid, public.submissions)', 'public.viva_summary_job_json(public.summary_jobs)',
]

const call = async (sql, params) => (await db.query(sql, params)).rows[0].result
const start = (who = actor.instructor, id = submission.a) => call('SELECT public.viva_summary_start($1::uuid, $2::bigint) AS result', [who, id])
const status = (who = actor.instructor, id = submission.a) => call('SELECT public.viva_summary_status($1::uuid, $2::bigint) AS result', [who, id])
const claim = (lease = 600) => call('SELECT public.viva_summary_claim($1) AS result', [lease])
const complete = (job, text) => call('SELECT public.viva_summary_complete($1::bigint, $2) AS result', [job, text])
const fail = (job, reason) => call('SELECT public.viva_summary_fail($1::bigint, $2) AS result', [job, reason])
const drafts = async id => (await db.query('SELECT original_text, decision FROM public.grading_summary_drafts WHERE submission_id = $1 ORDER BY id', [id])).rows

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

async function running() {
  const { job } = await start()
  await claim()
  return job.job_id
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text NOT NULL,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb, email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
  `)
  const schema = await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8')
  await db.exec(schema)
  // Section 36 is applied on its own to existing databases, so rerunning it must stay safe.
  const section36 = schema.indexOf('-- 36. SERVER-ONLY DRAFT SUMMARY JOBS')
  assert.ok(section36 > 0)
  await db.exec(schema.slice(section36))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name.toLowerCase()}@vt.edu`])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(`INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
    VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $2::uuid)`, [course, actor.instructor])
  for (const id of Object.values(exam)) {
    await db.query(`INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`, [id, course, actor.instructor])
  }
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['ta', 'ta'], ['second', 'ta'],
    ['otherTa', 'ta'], ['student', 'student'], ['studentB', 'student']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course, actor[name], role])
  }
  for (const [examId, student] of [[exam.open, actor.student], [exam.open, actor.studentB], [exam.approved, actor.student]]) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
  for (const [id, examId, student] of [[submission.a, exam.open, actor.student], [submission.partial, exam.open, actor.studentB],
    [submission.approved, exam.approved, actor.student]]) {
    await db.query(`INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', true)`, [id, examId, student, `synthetic/videos/${id}.webm`])
    await db.query('INSERT INTO public.submission_graders (submission_id, grader_id) VALUES ($1::bigint, $2::uuid)', [id, actor.ta])
  }
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, true)', [submission.a, actor.second])
  for (const [name, examId, max, position] of [['content', exam.open, 10, 1], ['delivery', exam.open, 5, 2], ['approvedExam', exam.approved, 5, 1]]) {
    criterion[name] = (await db.query(`INSERT INTO public.rubric_criteria (exam_id, position, name, description, max_points)
      VALUES ($1::bigint, $2, $3, $4, $5) RETURNING id::text`, [examId, position, name, `Synthetic ${name}`, max])).rows[0].id
  }
  for (const [name, no, speaker, text] of [['examiner', 1, 'examiner', 'What is a stack?'], ['student', 2, 'student', 'Last in, first out.']]) {
    segment[name] = (await db.query(`INSERT INTO public.transcript_segments (submission_id, segment_no, start_ms, end_ms, raw_speaker, speaker, text)
      VALUES ($1::bigint, $2, $3, $4, 'A', $5, $6) RETURNING id::text`, [submission.a, no, no * 1000, no * 1000 + 900, speaker, text])).rows[0].id
  }
  const suggestion = (await db.query(`INSERT INTO public.ai_suggestions (submission_id, criterion_id, suggested_points, rationale, status, model_name, prompt_version)
    VALUES ($1::bigint, $2::bigint, 8, 'Explains LIFO.', 'supported', 'gpt-oss-120b', '13.1-v2') RETURNING id`, [submission.a, criterion.content])).rows[0].id
  for (const id of [segment.examiner, segment.student]) {
    await db.query('INSERT INTO public.ai_suggestion_citations (suggestion_id, submission_id, segment_id) VALUES ($1, $2::bigint, $3::bigint)', [suggestion, submission.a, id])
  }
  const score = (sub, crit, grader, points, decision, comment, ai = null) => db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision, comment, ai_suggestion_id)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6, $7)`, [sub, crit, grader, points, decision, comment, ai])
  await score(submission.a, criterion.content, actor.ta, 8, 'accepted', 'Good definition.', suggestion)
  await score(submission.a, criterion.delivery, actor.ta, 3.5, 'overridden', 'Some pauses.')
  await score(submission.a, criterion.delivery, actor.second, 1, 'overridden', 'Second grader only.')
  await score(submission.partial, criterion.content, actor.ta, 6, 'overridden', null)
  await score(submission.approved, criterion.approvedExam, actor.ta, 5, 'overridden', null)
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('draft summary: privileges', () => {
  it('functions and the job table are server-only', async () => {
    for (const fn of FUNCTIONS) {
      const { rows } = await db.query(`SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
        has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated, has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [fn])
      assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true }, fn)
    }
    const { rows } = await db.query(`SELECT has_table_privilege('anon', 'public.summary_jobs', 'SELECT') AS anon,
      has_table_privilege('authenticated', 'public.summary_jobs', 'SELECT') AS authenticated`)
    assert.deepEqual(rows[0], { anon: false, authenticated: false })
  })
})

describe('draft summary: start and status', () => {
  it('the primary TA and the instructor may start; a duplicate start returns the job', async () => {
    const first = await start(actor.ta)
    assert.equal(first.started, true)
    assert.equal(first.job.state, 'queued')
    assert.equal(first.job.reason, null)
    const again = await start(actor.instructor)
    assert.deepEqual(again, { job: first.job, started: false })
    assert.deepEqual((await status(actor.ta)).job, first.job)
    const { rows } = await db.query("SELECT actor_user_id::text FROM public.audit_logs WHERE action = 'summary.requested'")
    assert.deepEqual(rows, [{ actor_user_id: actor.ta }])
  })

  it('status is null before any start', async () => {
    assert.deepEqual(await status(), { job: null })
  })

  it('refuses second graders, unassigned TAs, students and inactive accounts', async () => {
    for (const who of [actor.second, actor.otherTa, actor.student]) {
      await expectSqlState('PT403', () => start(who), 'Draft summary is not permitted')
      await expectSqlState('PT403', () => status(who), 'Draft summary is not permitted')
    }
    await expectSqlState('PT401', () => start(actor.inactive))
    await expectSqlState('PT401', () => status(uid(99)))
  })

  it('checks the submission and its state', async () => {
    await expectSqlState('PT422', () => start(actor.instructor, '0'))
    await expectSqlState('PT404', () => start(actor.instructor, submission.missing))
    await expectSqlState('PT409', () => start(actor.instructor, submission.partial), 'Score every criterion first')
    await expectSqlState('PT409', () => start(actor.instructor, submission.approved), 'Grades for this exam are approved')
  })
})

describe('draft summary: worker', () => {
  it('claims with the primary grader’s scores, comments and cited student segments', async () => {
    const { job } = await start()
    const payload = await claim()
    assert.equal(payload.job_id, job.job_id)
    assert.equal(payload.state, 'running')
    assert.equal(payload.attempt, 1)
    assert.deepEqual(payload.criteria, [
      { name: 'content', description: 'Synthetic content', max_points: '10', points: '8', decision: 'accepted', comment: 'Good definition.', evidence: ['Last in, first out.'] },
      { name: 'delivery', description: 'Synthetic delivery', max_points: '5', points: '3.5', decision: 'overridden', comment: 'Some pauses.', evidence: [] },
    ])
    assert.equal(await claim(), null)
  })

  it('saves a draft for 19.3 and treats a replay as a no-op', async () => {
    const job = await running()
    const saved = await complete(job, 'Draft total: 11.5 / 15 points.\n\nClear answer.')
    assert.equal(saved.saved, true)
    assert.equal(saved.job.state, 'done')
    assert.deepEqual(await drafts(submission.a), [{ original_text: 'Draft total: 11.5 / 15 points.\n\nClear answer.', decision: null }])
    assert.equal((await complete(job, 'Other text.')).saved, false)
    assert.equal((await drafts(submission.a)).length, 1)
    const review = await call('SELECT public.viva_summary_review($1::uuid, $2::bigint) AS result', [actor.ta, submission.a])
    assert.equal(review.draft.text, 'Draft total: 11.5 / 15 points.\n\nClear answer.')
    const { rows } = await db.query("SELECT target_id FROM public.audit_logs WHERE action = 'summary.drafted'")
    assert.deepEqual(rows, [{ target_id: job }])
  })

  it('a done job can be started again and its new draft wins', async () => {
    await complete(await running(), 'First.')
    const again = await start()
    assert.equal(again.started, true)
    await claim()
    await complete(again.job.job_id, 'Second.')
    assert.deepEqual((await drafts(submission.a)).map(d => d.original_text), ['First.', 'Second.'])
  })

  it('rejects bad text, unknown and idle jobs', async () => {
    const job = await running()
    for (const text of ['  ', 'x'.repeat(4001), null]) {
      await expectSqlState('PT422', () => complete(job, text), 'Draft text is invalid')
    }
    await expectSqlState('PT404', () => complete('999999', 'Text.'))
    await expectSqlState('PT422', () => fail(job, 'Not A Code'))
    const queued = (await start(actor.instructor, submission.a)).job.job_id
    assert.equal(queued, job)
  })

  it('a failure is saved once and a failed job can restart', async () => {
    const job = await running()
    const failed = await fail(job, 'arc_timeout')
    assert.deepEqual([failed.saved, failed.job.state, failed.job.reason], [true, 'failed', 'arc_timeout'])
    assert.equal((await fail(job, 'arc_timeout')).saved, false)
    assert.equal((await start()).job.state, 'queued')
  })

  it('a queued job cannot complete or fail', async () => {
    const { job } = await start()
    await expectSqlState('PT409', () => complete(job.job_id, 'Text.'))
    await expectSqlState('PT409', () => fail(job.job_id, 'arc_timeout'))
  })

  it('saves nothing when the exam is approved while ARC runs', async () => {
    const job = await running()
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    const closed = await complete(job, 'Text.')
    assert.deepEqual([closed.saved, closed.job.state, closed.job.reason], [false, 'failed', 'not_gradable'])
    assert.deepEqual(await drafts(submission.a), [])
  })

  it('gives up after 3 expired claims', async () => {
    const { job } = await start()
    for (let attempt = 1; attempt <= 3; attempt++) {
      await db.query("UPDATE public.summary_jobs SET claimed_at = now() - interval '1 hour' WHERE id = $1::bigint", [job.job_id])
      assert.equal((await claim(60)).attempt, attempt)
    }
    await db.query("UPDATE public.summary_jobs SET claimed_at = now() - interval '1 hour' WHERE id = $1::bigint", [job.job_id])
    assert.equal(await claim(60), null)
    assert.equal((await status()).job.reason, 'gave_up')
  })
})
