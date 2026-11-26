/**
 * Exam statistics (section 34, task 17.1) in real PostgreSQL/WASM.
 * From database/, run npm ci followed by npm test with Node >=22.22.3.
 * All identities and records below are synthetic; no hosted service is called.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { before, describe, it } from 'node:test'

const modulePath = process.env.VIVA_PGLITE_MODULE
if (modulePath && !isAbsolute(modulePath)) {
  throw new Error('VIVA_PGLITE_MODULE must be an absolute module path when supplied')
}
const { PGlite } = await import(modulePath ? pathToFileURL(modulePath).href : '@electric-sql/pglite')
const db = new PGlite()

const uid = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const actor = {
  instructor: uid(1),
  ta: uid(3),
  foreignInstructor: uid(6),
  inactive: uid(8),
  second: uid(9),
  studentA: uid(11),
  studentB: uid(12),
  studentPartial: uid(13),
  studentUngraded: uid(14),
  studentAbsent: uid(15),
  studentRemoved: uid(16),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = {
  main: '9223372036854775700',
  empty: '9223372036854775701',
  noRubric: '9223372036854775702',
  foreign: '9223372036854775703',
  demo: '9223372036854775704',
  missing: '9223372036854775799',
}
const DEMO_STUDENTS = 60
let nextSubmission = 5000
const ids = {}

function statistics(examId = exam.main, caller = actor.instructor) {
  return db.query('SELECT public.viva_exam_statistics($1::uuid, $2::bigint) AS result', [caller, examId])
    .then(({ rows }) => rows[0].result)
}

async function expectSqlState(code, call, message) {
  await assert.rejects(call, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

async function addSubmission(examId, studentId, { isActive = true, mainGrader = null } = {}) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, isActive],
  )
  if (mainGrader) await grader(id, mainGrader, false)
  return id
}

async function grader(submissionId, graderId, isSecond) {
  await db.query(
    `INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, $3)
     ON CONFLICT (submission_id, grader_id) DO UPDATE SET is_second_grader = EXCLUDED.is_second_grader`,
    [submissionId, graderId, isSecond],
  )
}

async function addCriterion(examId, position, maxPoints) {
  const { rows } = await db.query(
    'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id::text AS id',
    [examId, position, `Synthetic criterion ${position}`, maxPoints],
  )
  return rows[0].id
}

async function suggestion(submissionId, criterionId, points, status = 'supported') {
  const { rows } = await db.query(
    `INSERT INTO public.ai_suggestions (submission_id, criterion_id, suggested_points, status, model_name, prompt_version)
     VALUES ($1::bigint, $2::bigint, $3, $4, 'synthetic-model', 'v0') RETURNING id::text AS id`,
    [submissionId, criterionId, status === 'supported' ? points : null, status],
  )
  return rows[0].id
}

async function score(submissionId, criterionId, graderId, points, { decision = 'overridden', suggestionId = null } = {}) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision, ai_suggestion_id)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6::bigint)`,
    [submissionId, criterionId, graderId, points, decision, suggestionId],
  )
}

async function spent(submissionId, graderId, ms, action = 'score.overridden') {
  await db.query(
    `INSERT INTO public.audit_logs (actor_user_id, action, target_type, submission_id, time_spent_ms)
     VALUES ($1::uuid, $2, 'criterion_score', $3::bigint, $4)`,
    [graderId, action, submissionId, ms],
  )
}

async function assign(examId, studentId, status = 'active') {
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [examId, studentId, status])
}

async function addUser(id, name) {
  await db.query(
    'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
    [id, `synthetic-${name.toLowerCase()}@vt.edu`, JSON.stringify({ full_name: `Fixture ${name}` })],
  )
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
  // Section 34 is applied on its own to an existing database, so rerunning it must stay safe.
  const section = schema.indexOf('-- 34. SERVER-ONLY EXAM STATISTICS')
  assert.ok(section > 0)
  await db.exec(schema.slice(schema.lastIndexOf('-- ====', section)))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name !== 'missing') await addUser(id, name)
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.foreignInstructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.instructor],
  )
  for (const [name, id] of Object.entries(exam)) {
    if (id === exam.missing) continue
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3, true, $4::uuid)`,
      [id, id === exam.foreign ? course.foreign : course.own, `Synthetic ${name} exam`, actor.instructor],
    )
  }
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['ta', 'ta'], ['second', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])

  // Main exam: 15 points. Criteria are created out of position order to check the ordering.
  ids.delivery = await addCriterion(exam.main, 2, 5)
  ids.content = await addCriterion(exam.main, 1, 10)
  const otherExamCriterion = await addCriterion(exam.empty, 1, 4)
  for (const student of [actor.studentA, actor.studentB, actor.studentPartial, actor.studentUngraded, actor.studentAbsent]) {
    await assign(exam.main, student)
  }
  await assign(exam.main, actor.studentRemoved, 'removed')

  // A: graded by the TA, 8 + 4 = 12 (80%). Both scores started from AI suggestions.
  // The second grader's scores and a score on another exam's criterion never count.
  ids.a = await addSubmission(exam.main, actor.studentA, { mainGrader: actor.ta })
  await grader(ids.a, actor.second, true)
  await score(ids.a, ids.content, actor.ta, 8, { decision: 'accepted', suggestionId: await suggestion(ids.a, ids.content, 8) })
  await score(ids.a, ids.delivery, actor.ta, 4, { suggestionId: await suggestion(ids.a, ids.delivery, 5) })
  await score(ids.a, ids.content, actor.second, 1)
  await score(ids.a, ids.delivery, actor.second, 1)
  await score(ids.a, otherExamCriterion, actor.ta, 4)
  await spent(ids.a, actor.ta, 30_000, 'score.accepted')
  await spent(ids.a, actor.ta, 20_000)
  await spent(ids.a, actor.ta, null)
  await spent(ids.a, actor.second, 999_000)
  await spent(ids.a, actor.ta, 777_000, 'grading.claimed')

  // B: the instructor took over from the TA and graded 10 + 5 = 15 (100%). The TA's scores stop counting.
  // A supported suggestion existed for content, but the instructor did not start from it.
  ids.b = await addSubmission(exam.main, actor.studentB, { mainGrader: actor.instructor })
  await grader(ids.b, actor.ta, true)
  await suggestion(ids.b, ids.content, 9)
  await suggestion(ids.b, ids.delivery, null, 'unsupported')
  await score(ids.b, ids.content, actor.ta, 2)
  await score(ids.b, ids.delivery, actor.ta, 2)
  await score(ids.b, ids.content, actor.instructor, 10)
  await score(ids.b, ids.delivery, actor.instructor, 5, { decision: 'annotated' })
  await spent(ids.b, actor.instructor, 60_000)
  await spent(ids.b, actor.ta, 500_000)

  // Partial: only one criterion scored, so not graded; its score and time are left out.
  ids.partial = await addSubmission(exam.main, actor.studentPartial, { mainGrader: actor.ta })
  await score(ids.partial, ids.content, actor.ta, 1)
  await spent(ids.partial, actor.ta, 400_000)
  // Ungraded: submitted, with no scores. Its older attempt was fully graded but is not active.
  const old = await addSubmission(exam.main, actor.studentUngraded, { isActive: false, mainGrader: actor.ta })
  await score(old, ids.content, actor.ta, 0)
  await score(old, ids.delivery, actor.ta, 0)
  ids.ungraded = await addSubmission(exam.main, actor.studentUngraded)
  // Removed from the roster: a fully graded submission that never counts.
  const removed = await addSubmission(exam.main, actor.studentRemoved, { mainGrader: actor.ta })
  await score(removed, ids.content, actor.ta, 0)
  await score(removed, ids.delivery, actor.ta, 0)

  // Empty: rostered and submitted, nothing graded.
  await assign(exam.empty, actor.studentA)
  await addSubmission(exam.empty, actor.studentA)
  // No rubric: scores cannot be complete.
  await assign(exam.noRubric, actor.studentA)
  await addSubmission(exam.noRubric, actor.studentA, { mainGrader: actor.ta })

  // Demo class: 60 graded students, 4 criteria of 10 points, AI suggestions and review time on every score.
  const demoCriteria = []
  for (let position = 1; position <= 4; position++) demoCriteria.push(await addCriterion(exam.demo, position, 10))
  for (let n = 0; n < DEMO_STUDENTS; n++) {
    const student = uid(1000 + n)
    await addUser(student, `Demo${n}`)
    await assign(exam.demo, student)
    const submission = await addSubmission(exam.demo, student, { mainGrader: actor.ta })
    for (const [index, criterion] of demoCriteria.entries()) {
      const points = (n + index) % 11
      await score(submission, criterion, actor.ta, points,
        { decision: n % 2 ? 'accepted' : 'overridden', suggestionId: await suggestion(submission, criterion, points) })
      await spent(submission, actor.ta, 15_000 + n * 100)
    }
  }
})

describe('exam statistics: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_exam_statistics(uuid, bigint)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })

  it('rejects an inactive or missing account', async () => {
    await expectSqlState('PT401', statistics(exam.main, actor.inactive), 'Account is inactive or missing')
    await expectSqlState('PT401', statistics(exam.main, actor.missing))
  })

  it('rejects a bad or unknown exam ID', async () => {
    await expectSqlState('PT422', statistics('0'), 'A positive exam ID is required')
    await expectSqlState('PT404', statistics(exam.missing), 'Exam not found')
  })

  it('refuses TAs and instructors of other courses', async () => {
    await expectSqlState('PT403', statistics(exam.main, actor.ta), 'Exam statistics are not permitted')
    await expectSqlState('PT403', statistics(exam.foreign, actor.instructor))
    await expectSqlState('PT403', statistics(exam.main, actor.foreignInstructor))
  })
})

describe('exam statistics: the main exam', () => {
  it('counts only main-grader totals of complete, current, rostered submissions', async () => {
    const result = await statistics()
    assert.equal(result.exam_id, exam.main)
    assert.equal(result.course_id, course.own)
    assert.equal(result.points_possible, '15')
    assert.deepEqual(result.summary, {
      rostered: 5, submitted: 4, graded: 2, approved: false,
      mean: '13.5', median: '13.5', min: '12', max: '15', std_dev: '1.5',
    })
  })

  it('puts totals in percent bands, with 100% in the last band', async () => {
    const { distribution } = await statistics()
    assert.equal(distribution.length, 10)
    assert.deepEqual(distribution[0], { from_percent: 0, to_percent: 10, students: 0 })
    assert.deepEqual(distribution.map(band => band.students), [0, 0, 0, 0, 0, 0, 0, 0, 1, 1])
  })

  it('averages each criterion in rubric order', async () => {
    const { criteria } = await statistics()
    assert.deepEqual(criteria, [
      { id: ids.content, position: 1, name: 'Synthetic criterion 1', max_points: '10', graded: 2, mean: '9', mean_percent: '90', min: '8', max: '10' },
      { id: ids.delivery, position: 2, name: 'Synthetic criterion 2', max_points: '5', graded: 2, mean: '4.5', mean_percent: '90', min: '4', max: '5' },
    ])
  })

  it("sums the main grader's recorded score-save time per graded submission", async () => {
    // A: 30 s + 20 s (a save with no time, the second grader and a claim are left out); B: 60 s.
    assert.deepEqual((await statistics()).review_time, { submissions: 2, total_ms: 110_000, mean_ms: 55_000, median_ms: 55_000 })
  })

  it('reports how often graders started from a supported AI suggestion', async () => {
    assert.deepEqual((await statistics()).ai_assist, {
      scores: 4,
      with_suggestion_available: 3,
      started_from_suggestion: 2,
      accepted: 1,
      overridden: 1,
      annotated: 0,
      mean_abs_difference: '0.5',
    })
  })

  it('lists every rostered student with their current submission', async () => {
    const { students } = await statistics()
    assert.deepEqual(students.map(({ email, submission_id, graded, score }) => ({ email, submission_id, graded, score })), [
      { email: 'synthetic-studenta@vt.edu', submission_id: ids.a, graded: true, score: '12' },
      { email: 'synthetic-studentabsent@vt.edu', submission_id: null, graded: false, score: null },
      { email: 'synthetic-studentb@vt.edu', submission_id: ids.b, graded: true, score: '15' },
      { email: 'synthetic-studentpartial@vt.edu', submission_id: ids.partial, graded: false, score: null },
      { email: 'synthetic-studentungraded@vt.edu', submission_id: ids.ungraded, graded: false, score: null },
    ])
    assert.deepEqual(students[0], {
      student_id: actor.studentA, full_name: 'Fixture studentA', email: 'synthetic-studenta@vt.edu',
      submission_id: ids.a, status: 'ready_for_grading', graded: true, score: '12',
    })
  })

  it('shows approval', async () => {
    await db.query('BEGIN')
    try {
      await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.main, actor.instructor])
      assert.equal((await statistics()).summary.approved, true)
    } finally {
      await db.query('ROLLBACK')
    }
  })
})

describe('exam statistics: nothing graded', () => {
  const empty = {
    graded: 0, approved: false, mean: null, median: null, min: null, max: null, std_dev: null,
  }

  it('returns empty results, not errors, for an exam with no graded submissions', async () => {
    const result = await statistics(exam.empty)
    assert.deepEqual(result.summary, { rostered: 1, submitted: 1, ...empty })
    assert.deepEqual(result.distribution, [])
    assert.deepEqual(result.criteria.map(({ graded, mean, mean_percent, min, max }) => ({ graded, mean, mean_percent, min, max })),
      [{ graded: 0, mean: null, mean_percent: null, min: null, max: null }])
    assert.deepEqual(result.review_time, { submissions: 0, total_ms: 0, mean_ms: null, median_ms: null })
    assert.deepEqual(result.ai_assist, {
      scores: 0, with_suggestion_available: 0, started_from_suggestion: 0, accepted: 0, overridden: 0, annotated: 0, mean_abs_difference: null,
    })
    assert.equal(result.students.length, 1)
    assert.equal(result.students[0].graded, false)
  })

  it('treats an exam with no rubric as having nothing graded', async () => {
    const result = await statistics(exam.noRubric)
    assert.equal(result.points_possible, '0')
    assert.deepEqual(result.summary, { rostered: 1, submitted: 1, ...empty })
    assert.deepEqual(result.criteria, [])
    assert.deepEqual(result.distribution, [])
  })
})

describe('exam statistics: the 60-student demo class', () => {
  it('returns every part in under a second', async () => {
    await statistics(exam.demo)
    const started = performance.now()
    const result = await statistics(exam.demo)
    const elapsed = performance.now() - started
    assert.ok(elapsed < 1000, `took ${Math.round(elapsed)} ms`)
    assert.equal(result.summary.graded, DEMO_STUDENTS)
    assert.equal(result.students.length, DEMO_STUDENTS)
    assert.equal(result.distribution.reduce((sum, band) => sum + band.students, 0), DEMO_STUDENTS)
    assert.equal(result.criteria.length, 4)
    assert.deepEqual(result.criteria.map(criterion => criterion.graded), [60, 60, 60, 60])
    assert.equal(result.review_time.submissions, DEMO_STUDENTS)
    assert.equal(result.ai_assist.started_from_suggestion, DEMO_STUDENTS * 4)
    assert.equal(result.ai_assist.accepted, DEMO_STUDENTS * 2)
    assert.equal(result.ai_assist.mean_abs_difference, '0')
  })
})
