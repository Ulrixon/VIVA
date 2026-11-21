/**
 * Grade approval (section 28, task 12.4) in real PostgreSQL/WASM.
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
  foreignInstructor: uid(6),
  inactive: uid(8),
  secondGrader: uid(9),
  studentA: uid(11),
  studentB: uid(12),
  studentResubmitted: uid(14),
  studentRemoved: uid(15),
  studentNoWork: uid(16),
  missing: uid(99),
}
const email = {
  studentA: 'aaron@vt.edu',
  studentB: 'beth@vt.edu',
  studentResubmitted: 'dmitri@vt.edu',
  studentRemoved: 'eve@vt.edu',
  studentNoWork: 'gina@vt.edu',
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = {
  ready: '9223372036854775500',
  partial: '9223372036854775501',
  empty: '9223372036854775502',
  noRubric: '9223372036854775503',
  foreign: '9223372036854775504',
  missing: '9223372036854775599',
}
const ids = {}
let nextSubmission = 5000

const call = (fn, examId, caller = actor.instructor) =>
  db.query(`SELECT public.${fn}($1::uuid, $2::bigint) AS result`, [caller, examId]).then(({ rows }) => rows[0].result)
const read = (examId = exam.ready, caller) => call('viva_grade_approval_read', examId, caller)
const approve = (examId = exam.ready, caller) => call('viva_grade_approve', examId, caller)

async function expectSqlState(code, run, message) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(run, error => {
      assert.equal(error.code, code, error.message)
      if (message !== undefined) assert.equal(error.message, message)
      return true
    })
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
  }
}

async function addSubmission(examId, studentId, status, { isActive = true } = {}) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, status, isActive],
  )
  return id
}

async function addCriterion(examId, position, maxPoints) {
  const { rows } = await db.query(
    'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id',
    [examId, position, `Synthetic criterion ${position}`, maxPoints],
  )
  return String(rows[0].id)
}

async function score(submissionId, criterionId, points, grader = actor.instructor) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'overridden')`,
    [submissionId, criterionId, grader, points],
  )
}

async function grader(submissionId, who = actor.instructor, second = false) {
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, $3)', [submissionId, who, second])
}

async function roster(examId, ...students) {
  for (const student of students) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
}

async function statuses(...submissionIds) {
  const { rows } = await db.query('SELECT id::text AS id, status FROM public.submissions WHERE id = ANY($1::bigint[]) ORDER BY id', [submissionIds])
  return Object.fromEntries(rows.map(row => [row.id, row.status]))
}

async function approvalAudits(examId) {
  const { rows } = await db.query(
    "SELECT actor_user_id, new_value FROM public.audit_logs WHERE action = 'grades.approved' AND target_id = $1", [examId])
  return rows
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
  // Section 28 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section28 = schema.indexOf('-- 28. SERVER-ONLY GRADE APPROVAL')
  assert.ok(section28 > 0)
  await db.exec(schema.slice(section28))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query(
      'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [id, email[name] ?? `synthetic-${name.toLowerCase()}@vt.edu`, JSON.stringify({ full_name: `Fixture ${name}` })],
    )
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.foreignInstructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query('UPDATE public.users SET full_name = NULL WHERE id = $1::uuid', [actor.studentB])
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
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taGrader', 'ta'], ['secondGrader', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [exam.ready, actor.taGrader])

  // Ready: rubric worth 17.5; every listed submission is fully scored by its main grader.
  ids.content = await addCriterion(exam.ready, 1, 10)
  ids.delivery = await addCriterion(exam.ready, 2, 7.5)
  await roster(exam.ready, actor.studentA, actor.studentB, actor.studentResubmitted, actor.studentRemoved, actor.studentNoWork)
  // A: instructor is main grader; the second grader's scores do not count.
  ids.a = await addSubmission(exam.ready, actor.studentA, 'ready_for_grading')
  await grader(ids.a)
  await score(ids.a, ids.content, 8)
  await score(ids.a, ids.delivery, 6.5)
  await grader(ids.a, actor.secondGrader, true)
  await score(ids.a, ids.content, 1, actor.secondGrader)
  // B: a TA is main grader; no full name.
  ids.b = await addSubmission(exam.ready, actor.studentB, 'graded')
  await grader(ids.b, actor.taGrader)
  await score(ids.b, ids.content, 10, actor.taGrader)
  await score(ids.b, ids.delivery, 7.5, actor.taGrader)
  // Resubmitted: an unscored earlier attempt is ignored; the active one is complete.
  ids.old = await addSubmission(exam.ready, actor.studentResubmitted, 'ready_for_grading', { isActive: false })
  ids.resubmitted = await addSubmission(exam.ready, actor.studentResubmitted, 'ready_for_grading')
  await grader(ids.resubmitted)
  await score(ids.resubmitted, ids.content, 0)
  await score(ids.resubmitted, ids.delivery, 0)
  // Removed from the roster: unscored and ignored.
  ids.removed = await addSubmission(exam.ready, actor.studentRemoved, 'ready_for_grading')
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.ready, actor.studentRemoved])

  // Partial: one complete submission, one missing a criterion, one still transcribing.
  ids.partialOne = await addCriterion(exam.partial, 1, 5)
  ids.partialTwo = await addCriterion(exam.partial, 2, 5)
  await roster(exam.partial, actor.studentA, actor.studentB, actor.studentNoWork)
  ids.partialDone = await addSubmission(exam.partial, actor.studentA, 'ready_for_grading')
  await grader(ids.partialDone)
  await score(ids.partialDone, ids.partialOne, 5)
  await score(ids.partialDone, ids.partialTwo, 4.25)
  ids.partialHalf = await addSubmission(exam.partial, actor.studentB, 'ready_for_grading')
  await grader(ids.partialHalf)
  await score(ids.partialHalf, ids.partialOne, 3)
  ids.partialNew = await addSubmission(exam.partial, actor.studentNoWork, 'transcribing')

  // Empty: rubric and roster, no submissions.
  await addCriterion(exam.empty, 1, 5)
  await roster(exam.empty, actor.studentA)

  // No rubric: one submission with a main grader.
  await roster(exam.noRubric, actor.studentA)
  ids.noRubric = await addSubmission(exam.noRubric, actor.studentA, 'ready_for_grading')
  await grader(ids.noRubric)
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('grade approval: privileges', () => {
  it('is executable by service_role only', async () => {
    for (const signature of ['viva_grade_approval_read(uuid, bigint)', 'viva_grade_approve(uuid, bigint)',
      'viva_grade_approval_state(bigint)', 'viva_grade_approval_access(uuid, bigint, boolean)']) {
      const { rows } = await db.query(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
        [`public.${signature}`],
      )
      assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true }, signature)
    }
  })

  for (const [name, fn] of [['read', read], ['approve', approve]]) {
    it(`${name}: only an active instructor of the course`, async () => {
      await expectSqlState('PT401', () => fn(exam.ready, actor.inactive), 'Account is inactive or missing')
      await expectSqlState('PT401', () => fn(exam.ready, actor.missing))
      await expectSqlState('PT403', () => fn(exam.ready, actor.taGrader), 'Grade approval is not permitted')
      await expectSqlState('PT403', () => fn(exam.ready, actor.studentA))
      await expectSqlState('PT403', () => fn(exam.ready, actor.foreignInstructor))
      await expectSqlState('PT403', () => fn(exam.foreign))
      await expectSqlState('PT404', () => fn(exam.missing), 'Exam not found')
      await expectSqlState('PT422', () => fn('0'), 'A positive exam ID is required')
      assert.deepEqual(await approvalAudits(exam.ready), [])
    })
  }
})

describe('grade approval: read', () => {
  // Sorted by name, or email when there is no name: beth@vt.edu before Fixture studentA.
  it('lists active rostered submissions with the main grader total', async () => {
    assert.deepEqual(await read(), {
      exam_id: exam.ready,
      title: 'Synthetic ready exam',
      criteria_count: 2,
      points_possible: '17.5',
      rostered: 4,
      approval: null,
      submissions: [
        { submission_id: ids.b, student_id: actor.studentB, full_name: null, email: 'beth@vt.edu',
          status: 'graded', scored: 2, score: '17.5', complete: true },
        { submission_id: ids.a, student_id: actor.studentA, full_name: 'Fixture studentA', email: 'aaron@vt.edu',
          status: 'ready_for_grading', scored: 2, score: '14.5', complete: true },
        { submission_id: ids.resubmitted, student_id: actor.studentResubmitted, full_name: 'Fixture studentResubmitted',
          email: 'dmitri@vt.edu', status: 'ready_for_grading', scored: 2, score: '0', complete: true },
      ],
    })
  })

  it('marks missing scores, a missing main grader and a missing rubric as incomplete', async () => {
    const partial = await read(exam.partial)
    assert.deepEqual(partial.submissions.map(item => [item.submission_id, item.scored, item.score, item.complete]), [
      [ids.partialHalf, 1, '3', false],
      [ids.partialDone, 2, '9.25', true],
      [ids.partialNew, 0, null, false],
    ])
    const noRubric = await read(exam.noRubric)
    assert.equal(noRubric.criteria_count, 0)
    assert.equal(noRubric.points_possible, '0')
    assert.deepEqual(noRubric.submissions.map(item => [item.scored, item.score, item.complete]), [[0, '0', false]])
    assert.deepEqual((await read(exam.empty)).submissions, [])
  })

  it('writes nothing', async () => {
    await read()
    assert.deepEqual(await approvalAudits(exam.ready), [])
    const { rows } = await db.query('SELECT count(*)::int AS n FROM public.grade_approvals')
    assert.equal(rows[0].n, 0)
  })
})

describe('grade approval: approve', () => {
  it('approves every listed submission, records who and when, and audits the totals', async () => {
    const state = await approve()
    assert.match(state.approval.approved_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    assert.deepEqual(state.approval.approved_by, { full_name: 'Fixture instructor', email: 'synthetic-instructor@vt.edu' })
    assert.deepEqual(state.submissions.map(item => [item.submission_id, item.status, item.score]),
      [[ids.b, 'approved', '17.5'], [ids.a, 'approved', '14.5'], [ids.resubmitted, 'approved', '0']])
    // Only listed submissions change: not the earlier attempt or the removed student's work.
    assert.deepEqual(await statuses(ids.old, ids.removed), { [ids.old]: 'ready_for_grading', [ids.removed]: 'ready_for_grading' })
    const { rows } = await db.query('SELECT approved_by FROM public.grade_approvals WHERE exam_id = $1::bigint', [exam.ready])
    assert.deepEqual(rows, [{ approved_by: actor.instructor }])
    assert.deepEqual(await approvalAudits(exam.ready), [{ actor_user_id: actor.instructor, new_value: {
      submission_count: 3, scores: { [ids.a]: '14.5', [ids.b]: '17.5', [ids.resubmitted]: '0' } } }])
    assert.deepEqual(await read(), state)
  })

  it('makes the export return the approved totals', async () => {
    await approve()
    const exported = await db.query('SELECT public.viva_grade_export($1::uuid, $2::bigint) AS result', [actor.instructor, exam.ready])
    assert.deepEqual(exported.rows[0].result.students.map(student => [student.email, student.score]),
      [['aaron@vt.edu', '14.5'], ['beth@vt.edu', '17.5'], ['dmitri@vt.edu', '0']])
  })

  it('approves once; later score saves are refused', async () => {
    await approve()
    await expectSqlState('PT409', () => approve(), 'Grades for this exam are already approved')
    await expectSqlState('PT409', () => db.query(
      `SELECT public.viva_score_submit($1::uuid, $2::bigint, $3::bigint, 5, 'overridden')`, [actor.instructor, ids.a, ids.content]),
    'Grades for this exam are approved')
    assert.equal((await approvalAudits(exam.ready)).length, 1)
  })

  it('refuses incomplete grades and changes nothing', async () => {
    await expectSqlState('PT409', () => approve(exam.partial), 'Grades for this exam are incomplete')
    await expectSqlState('PT409', () => approve(exam.noRubric), 'Grades for this exam are incomplete')
    assert.deepEqual(await statuses(ids.partialDone, ids.partialHalf, ids.partialNew),
      { [ids.partialDone]: 'ready_for_grading', [ids.partialHalf]: 'ready_for_grading', [ids.partialNew]: 'transcribing' })
    assert.equal((await read(exam.partial)).approval, null)
    assert.deepEqual(await approvalAudits(exam.partial), [])
  })

  it('refuses an exam with no submissions', async () => {
    await expectSqlState('PT409', () => approve(exam.empty), 'There are no submissions to approve')
    assert.equal((await read(exam.empty)).approval, null)
  })

  it('shows a deleted approver as null', async () => {
    await approve()
    await db.query('UPDATE public.grade_approvals SET approved_by = NULL WHERE exam_id = $1::bigint', [exam.ready])
    assert.equal((await read()).approval.approved_by, null)
  })
})
