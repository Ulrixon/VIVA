/**
 * Grader agreement (section 30, task 20.3) in real PostgreSQL/WASM.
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
// IDs sort instructor < ta < second, which fixes grader_a/grader_b below.
const actor = {
  instructor: uid(1),
  ta: uid(3),
  foreignInstructor: uid(6),
  inactive: uid(8),
  second: uid(9),
  studentA: uid(11),
  studentB: uid(12),
  studentOld: uid(13),
  studentRemoved: uid(14),
  studentPartial: uid(15),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = {
  main: '9223372036854775700',
  single: '9223372036854775701',
  foreign: '9223372036854775702',
  missing: '9223372036854775799',
}
let nextSubmission = 4000
const ids = {}

function agreement(examId = exam.main, caller = actor.instructor) {
  return db.query('SELECT public.viva_grader_agreement($1::uuid, $2::bigint) AS result', [caller, examId])
    .then(({ rows }) => rows[0].result)
}

async function expectSqlState(code, call, message) {
  await assert.rejects(call, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

async function addSubmission(examId, studentId, { isActive = true } = {}) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'graded', $5)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, isActive],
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

async function score(submissionId, criterionId, grader, points) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'overridden')`,
    [submissionId, criterionId, grader, points],
  )
}

async function assign(examId, studentId, status = 'active') {
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [examId, studentId, status])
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
  // Section 30 is applied on its own to an existing database, so rerunning it must stay safe.
  // This reruns section 30 and section 31 after it, which uses section 30's viva_grader_finished.
  const section = schema.indexOf('-- 30. SERVER-ONLY GRADER AGREEMENT')
  assert.ok(section > 0)
  const section30 = schema.slice(section)
  assert.ok(section30.includes('viva_grader_agreement') && !section30.includes('viva_grading_fail'))
  await db.exec(section30)
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query(
      'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [id, `synthetic-${name.toLowerCase()}@vt.edu`, JSON.stringify({ full_name: `Fixture ${name}` })],
    )
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.foreignInstructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query('UPDATE public.users SET full_name = NULL WHERE id = $1::uuid', [actor.second])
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

  // Criteria are created out of position order to check the ordering.
  ids.delivery = await addCriterion(exam.main, 2, 5)
  ids.content = await addCriterion(exam.main, 1, 10)
  const otherExamCriterion = await addCriterion(exam.single, 1, 4)
  for (const student of [actor.studentA, actor.studentB, actor.studentOld, actor.studentPartial]) await assign(exam.main, student)
  await assign(exam.main, actor.studentRemoved, 'removed')

  // A: the TA and the second grader score both criteria; a score on another exam's criterion is ignored.
  ids.a = await addSubmission(exam.main, actor.studentA)
  await score(ids.a, ids.content, actor.ta, 8)
  await score(ids.a, ids.delivery, actor.ta, 4.5)
  await score(ids.a, ids.content, actor.second, 6)
  await score(ids.a, ids.delivery, actor.second, 4.5)
  await score(ids.a, otherExamCriterion, actor.ta, 1)
  await score(ids.a, otherExamCriterion, actor.second, 2)
  // B: three graders (an instructor took over), each scoring both criteria.
  ids.b = await addSubmission(exam.main, actor.studentB)
  await score(ids.b, ids.content, actor.ta, 7)
  await score(ids.b, ids.content, actor.second, 9)
  await score(ids.b, ids.content, actor.instructor, 8)
  await score(ids.b, ids.delivery, actor.ta, 2)
  await score(ids.b, ids.delivery, actor.second, 4)
  await score(ids.b, ids.delivery, actor.instructor, 3)
  // Partial (task 20.4): the second grader has not finished, so the submission is left out,
  // although both scored content.
  ids.partial = await addSubmission(exam.main, actor.studentPartial)
  await score(ids.partial, ids.content, actor.ta, 5)
  await score(ids.partial, ids.delivery, actor.ta, 5)
  await score(ids.partial, ids.content, actor.second, 1)
  // Left out: an older attempt and a removed student.
  for (const [student, options] of [[actor.studentOld, { isActive: false }], [actor.studentRemoved, {}]]) {
    const id = await addSubmission(exam.main, student, options)
    for (const grader of [actor.ta, actor.second]) {
      await score(id, ids.content, grader, grader === actor.ta ? 1 : 10)
      await score(id, ids.delivery, grader, 1)
    }
  }
  await addSubmission(exam.main, actor.studentOld)
  // Single: only one grader.
  await assign(exam.single, actor.studentA)
  const single = await addSubmission(exam.single, actor.studentA)
  await score(single, otherExamCriterion, actor.ta, 3)
})

describe('grader agreement: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_grader_agreement(uuid, bigint)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })
})

describe('grader agreement: paired scores', () => {
  it('returns every pair of graders on the same submission and criterion', async () => {
    const pair = (submission, criterion, a, b, pa, pb) => ({
      submission_id: submission, criterion_id: criterion, grader_a: a, grader_b: b, points_a: pa, points_b: pb,
    })
    assert.deepEqual(await agreement(), {
      exam_id: exam.main,
      criteria: [
        { id: ids.content, name: 'Synthetic criterion 1', max_points: '10' },
        { id: ids.delivery, name: 'Synthetic criterion 2', max_points: '5' },
      ],
      graders: [
        { id: actor.instructor, full_name: 'Fixture instructor', email: 'synthetic-instructor@vt.edu' },
        { id: actor.ta, full_name: 'Fixture ta', email: 'synthetic-ta@vt.edu' },
        { id: actor.second, full_name: null, email: 'synthetic-second@vt.edu' },
      ],
      pairs: [
        pair(ids.a, ids.content, actor.ta, actor.second, '8', '6'),
        pair(ids.a, ids.delivery, actor.ta, actor.second, '4.5', '4.5'),
        pair(ids.b, ids.content, actor.instructor, actor.ta, '8', '7'),
        pair(ids.b, ids.content, actor.instructor, actor.second, '8', '9'),
        pair(ids.b, ids.content, actor.ta, actor.second, '7', '9'),
        pair(ids.b, ids.delivery, actor.instructor, actor.ta, '3', '2'),
        pair(ids.b, ids.delivery, actor.instructor, actor.second, '3', '4'),
        pair(ids.b, ids.delivery, actor.ta, actor.second, '2', '4'),
      ],
    })
  })

  it('leaves out a submission until both graders have finished (task 20.4)', async () => {
    const left = result => result.pairs.filter(p => p.submission_id === ids.partial)
    assert.deepEqual(left(await agreement()), [])
    await score(ids.partial, ids.delivery, actor.second, 2)
    assert.deepEqual(left(await agreement()).map(p => [p.criterion_id, p.points_a, p.points_b]),
      [[ids.content, '5', '1'], [ids.delivery, '5', '2']])
    await db.query('DELETE FROM public.criterion_scores WHERE submission_id = $1::bigint AND grader_id = $2::uuid AND criterion_id = $3::bigint',
      [ids.partial, actor.second, ids.delivery])
  })

  it('returns no pairs when each submission has one grader', async () => {
    const result = await agreement(exam.single)
    assert.deepEqual(result.pairs, [])
    assert.deepEqual(result.graders, [])
    assert.equal(result.criteria.length, 1)
  })

  it('writes nothing to the audit log', async () => {
    await agreement()
    const { rows } = await db.query('SELECT count(*)::int AS n FROM public.audit_logs')
    assert.equal(rows[0].n, 0)
  })
})

describe('grader agreement: refusals', () => {
  it('allows only instructors of the course', async () => {
    for (const caller of [actor.ta, actor.second, actor.foreignInstructor, actor.studentA]) {
      await expectSqlState('PT403', () => agreement(exam.main, caller), 'Grader agreement is not permitted')
    }
    await expectSqlState('PT403', () => agreement(exam.foreign), 'Grader agreement is not permitted')
  })

  it('checks the account, the ID and the exam first', async () => {
    await expectSqlState('PT401', () => agreement(exam.main, actor.inactive))
    await expectSqlState('PT401', () => agreement(exam.main, actor.missing))
    await expectSqlState('PT422', () => agreement('0'), 'A positive exam ID is required')
    await expectSqlState('PT404', () => agreement(exam.missing), 'Exam not found')
  })
})
