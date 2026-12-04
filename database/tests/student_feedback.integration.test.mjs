/**
 * Student feedback (section 36, task 16.1) in real PostgreSQL/WASM.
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
  second: uid(9),
  studentA: uid(11),
  studentB: uid(12),
  inactive: uid(13),
  missing: uid(99),
}
const course = '9007199254740993'
const exam = { approved: '9223372036854775700', pending: '9223372036854775701' }
let nextSubmission = 5000
const ids = {}

function feedback(submissionId, caller = actor.studentA) {
  return db.query('SELECT public.viva_student_feedback($1::uuid, $2::bigint) AS result', [caller, submissionId])
    .then(({ rows }) => rows[0].result)
}

async function expectSqlState(code, call, message) {
  await assert.rejects(call, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

async function addSubmission(examId, studentId, { isActive = true, status = 'graded' } = {}) {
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
    'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id::text AS id',
    [examId, position, `Synthetic criterion ${position}`, maxPoints],
  )
  return rows[0].id
}

async function score(submissionId, criterionId, grader, points, comment = null) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision, comment)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'overridden', $5)`,
    [submissionId, criterionId, grader, points, comment],
  )
}

async function grader(submissionId, graderId, second = false) {
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, $3)',
    [submissionId, graderId, second])
}

async function interval(submissionId, graderId, criterionId, startMs) {
  await db.query('INSERT INTO public.grader_intervals (submission_id, grader_id, criterion_id, start_ms, end_ms) VALUES ($1::bigint, $2::uuid, $3::bigint, $4, $5)',
    [submissionId, graderId, criterionId, startMs, startMs + 1000])
}

async function approve(examId) {
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [examId, actor.instructor])
  await db.query("UPDATE public.submissions SET status = 'approved' WHERE exam_id = $1::bigint AND is_active", [examId])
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
  // Hosted databases get section 36 from this migration; it must match the schema and rerun safely.
  const migration = await readFile(new URL('../migrations/2026-12-03-student-feedback.sql', import.meta.url), 'utf8')
  assert.ok(schema.includes(migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.viva_student_feedback('))))
  await db.exec(migration)
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name.toLowerCase()}@vt.edu`])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = $1::uuid", [actor.instructor])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $2::uuid)`,
    [course, actor.instructor],
  )
  for (const id of Object.values(exam)) {
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`,
      [id, course, actor.instructor],
    )
  }
  for (const [name, role] of [['instructor', 'instructor'], ['ta', 'ta'], ['second', 'ta'],
    ['studentA', 'student'], ['studentB', 'student'], ['inactive', 'student']]) {
    await db.query(
      'INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3) ON CONFLICT DO NOTHING',
      [course, actor[name], role],
    )
  }
  for (const examId of Object.values(exam)) {
    for (const student of [actor.studentA, actor.studentB, actor.inactive]) {
      await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [examId, student])
    }
  }

  // Criteria are created out of position order to check the ordering.
  ids.delivery = await addCriterion(exam.approved, 2, 6)
  ids.content = await addCriterion(exam.approved, 1, 4)
  ids.pendingCriterion = await addCriterion(exam.pending, 1, 4)

  // A's earlier attempt stays inactive; the active one is graded by the TA (main) and a second grader.
  ids.old = await addSubmission(exam.approved, actor.studentA, { isActive: false })
  ids.a = await addSubmission(exam.approved, actor.studentA)
  await grader(ids.a, actor.ta)
  await grader(ids.a, actor.second, true)
  await score(ids.a, ids.content, actor.ta, 3.5, 'Explain the mechanism.')
  await score(ids.a, ids.delivery, actor.ta, 6.00)
  await score(ids.a, ids.content, actor.second, 1, 'Second grader note')
  await score(ids.a, ids.delivery, actor.second, 1)
  await interval(ids.a, actor.ta, ids.content, 61000)
  await interval(ids.a, actor.ta, ids.content, 5000)
  await interval(ids.a, actor.second, ids.delivery, 100)
  await interval(ids.a, actor.second, ids.content, 10)

  ids.b = await addSubmission(exam.approved, actor.studentB)
  await grader(ids.b, actor.ta)
  await score(ids.b, ids.content, actor.ta, 2)
  await score(ids.b, ids.delivery, actor.ta, 2)

  ids.pending = await addSubmission(exam.pending, actor.studentA)
  await grader(ids.pending, actor.ta)
  await score(ids.pending, ids.pendingCriterion, actor.ta, 4, 'Not yet visible')
})

describe('student feedback: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_student_feedback(uuid, bigint)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })
})

describe('student feedback: before approval', () => {
  it('returns only the identity fields and approved:false', async () => {
    assert.deepEqual(await feedback(ids.pending), {
      student_id: actor.studentA, exam_id: exam.pending, submission_id: ids.pending, approved: false,
    })
  })
})

describe('student feedback: after approval', () => {
  before(() => approve(exam.approved))

  it('shows the owner the main grader\'s scores and comments in rubric order', async () => {
    const result = await feedback(ids.a)
    assert.deepEqual(result, {
      student_id: actor.studentA,
      exam_id: exam.approved,
      submission_id: ids.a,
      approved: true,
      final_comment: null,
      criteria: [
        { criterion_id: ids.content, name: 'Synthetic criterion 1', score: '3.5', max_points: '4', comment: 'Explain the mechanism.', evidence_start_ms: 5000 },
        { criterion_id: ids.delivery, name: 'Synthetic criterion 2', score: '6', max_points: '6', comment: null, evidence_start_ms: null },
      ],
      storage: { video_key: `synthetic/videos/${ids.a}.webm` },
    })
  })

  it('treats an earlier inactive attempt as pending', async () => {
    assert.deepEqual(await feedback(ids.old), {
      student_id: actor.studentA, exam_id: exam.approved, submission_id: ids.old, approved: false,
    })
  })

  it('treats an approved attempt replaced by a newer one as pending', async () => {
    // The export counts only active submissions, so feedback must not show these grades.
    await db.query('UPDATE public.submissions SET is_active = false WHERE id = $1::bigint', [ids.a])
    try {
      assert.equal((await feedback(ids.a)).approved, false)
    } finally {
      await db.query('UPDATE public.submissions SET is_active = true WHERE id = $1::bigint', [ids.a])
    }
  })

  it('refuses another student, the TA and the instructor', async () => {
    for (const caller of [actor.studentB, actor.ta, actor.instructor]) {
      await expectSqlState('PT403', feedback(ids.a, caller), 'Feedback access is not permitted')
    }
  })

  it('refuses inactive accounts, bad IDs and reports missing submissions', async () => {
    await expectSqlState('PT401', feedback(ids.a, actor.inactive))
    await expectSqlState('PT401', feedback(ids.a, actor.missing))
    await expectSqlState('PT422', feedback('0'))
    await expectSqlState('PT404', feedback('9223372036854775000'), 'Submission not found')
  })

  it('refuses incomplete approved grades', async () => {
    await db.query('DELETE FROM public.criterion_scores WHERE submission_id = $1::bigint AND criterion_id = $2::bigint', [ids.b, ids.delivery])
    await expectSqlState('PT409', feedback(ids.b, actor.studentB), 'Approved grades are incomplete')
  })

  it('refuses a student removed from the roster', async () => {
    await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.approved, actor.studentA])
    await expectSqlState('PT403', feedback(ids.a))
  })
})
