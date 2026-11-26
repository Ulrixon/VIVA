// Task 20.6: viva_ta_drift_read (schema section 34). Synthetic data only.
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
  professor: uid(1),
  coInstructor: uid(2),
  tara: uid(3),
  quiet: uid(4),
  listed: uid(5),
  foreignInstructor: uid(6),
  student: uid(7),
  inactive: uid(8),
  dropped: uid(9),
  studentA: uid(11),
  studentB: uid(12),
  studentC: uid(13),
  studentRemoved: uid(14),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { main: '9223372036854775700', other: '9223372036854775701', missing: '9223372036854775799' }
const ids = {}
let nextSubmission = 6000

function drift(caller, examId = exam.main) {
  return db.query('SELECT public.viva_ta_drift_read($1::uuid, $2::bigint) AS result', [caller, examId])
    .then(({ rows }) => rows[0].result)
}

async function expectSqlState(code, call, message) {
  await assert.rejects(call, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

async function addSubmission(examId, studentId, isActive = true) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`,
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
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'overridden')
     ON CONFLICT (submission_id, criterion_id, grader_id) DO UPDATE SET points = EXCLUDED.points`,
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
  // Section 34 is applied on its own to an existing database, so rerunning it must stay safe.
  const section = schema.indexOf('-- 34. SERVER-ONLY TA DRIFT READ')
  assert.ok(section > 0)
  await db.exec(schema.slice(section))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [id, `synthetic-${name.toLowerCase()}@vt.edu`, JSON.stringify({ full_name: `Fixture ${name}` })])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])",
    [[actor.professor, actor.coInstructor, actor.foreignInstructor]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query('UPDATE public.users SET full_name = NULL WHERE id = $1::uuid', [actor.listed])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.professor],
  )
  for (const [name, id] of [['main', exam.main], ['other', exam.other]]) {
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3, true, $4::uuid)`, [id, course.own, `Synthetic ${name} exam`, actor.professor])
  }
  for (const [name, role] of [['professor', 'instructor'], ['coInstructor', 'instructor'], ['inactive', 'instructor'],
    ['tara', 'ta'], ['quiet', 'ta'], ['listed', 'ta'], ['student', 'student'], ['dropped', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)',
    [course.foreign, actor.foreignInstructor, 'instructor'])
  // Listed is a grader of the exam but has not scored; quiet is a TA of the course but neither.
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [exam.main, actor.listed])

  // Created out of position order to check the ordering.
  ids.delivery = await addCriterion(exam.main, 2, 5)
  ids.content = await addCriterion(exam.main, 1, 10)
  const otherCriterion = await addCriterion(exam.other, 1, 4)
  for (const student of [actor.studentA, actor.studentB, actor.studentC]) await assign(exam.main, student)
  await assign(exam.main, actor.studentRemoved, 'removed')
  await assign(exam.other, actor.studentA)

  // Instructors: professor 6 + 7 on content, co-instructor 8 on content, professor 3 on delivery.
  ids.a = await addSubmission(exam.main, actor.studentA)
  await score(ids.a, ids.content, actor.professor, 6)
  await score(ids.a, ids.delivery, actor.professor, 3)
  ids.b = await addSubmission(exam.main, actor.studentB)
  await score(ids.b, ids.content, actor.professor, 7)
  await score(ids.b, ids.content, actor.coInstructor, 8)
  // Tara: 9 and 8.5 on content, 4 on delivery.
  await score(ids.a, ids.content, actor.tara, 9)
  ids.c = await addSubmission(exam.main, actor.studentC)
  await score(ids.c, ids.content, actor.tara, 8.5)
  await score(ids.c, ids.delivery, actor.tara, 4)
  // Left out: an older attempt, a removed student, another exam, and a grader no longer enrolled.
  const old = await addSubmission(exam.main, actor.studentA, false)
  await score(old, ids.content, actor.tara, 0)
  await score(old, ids.content, actor.professor, 0)
  const removed = await addSubmission(exam.main, actor.studentRemoved)
  await score(removed, ids.content, actor.tara, 0)
  const other = await addSubmission(exam.other, actor.studentA)
  await score(other, otherCriterion, actor.tara, 1)
  await db.query('DELETE FROM public.enrollments WHERE user_id = $1::uuid', [actor.dropped])
  await score(ids.b, ids.content, actor.dropped, 1)
})

describe('TA drift: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_ta_drift_read(uuid, bigint)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })
})

describe('TA drift: instructor view (task 20.6)', () => {
  it('returns criteria in position order, pooled instructor totals and every TA of the exam', async () => {
    const result = await drift(actor.professor)
    assert.equal(result.exam_id, exam.main)
    assert.equal(result.viewer_role, 'instructor')
    assert.deepEqual(result.criteria, [
      { id: ids.content, name: 'Synthetic criterion 1', max_points: '10' },
      { id: ids.delivery, name: 'Synthetic criterion 2', max_points: '5' },
    ])
    assert.deepEqual(result.instructors, [
      { criterion_id: ids.content, scores: 3, total: '21' },
      { criterion_id: ids.delivery, scores: 1, total: '3' },
    ])
    // Listed (no name, sorted by email) is a grader without scores; quiet is not shown.
    assert.deepEqual(result.tas.map(ta => [ta.id, ta.full_name]), [[actor.tara, 'Fixture tara'], [actor.listed, null]])
    assert.deepEqual(result.tas[0].criteria, [
      { criterion_id: ids.content, scores: 2, total: '17.5' },
      { criterion_id: ids.delivery, scores: 1, total: '4' },
    ])
    assert.deepEqual(result.tas[1].criteria, [])
  })

  it('reflects a changed score on the next read', async () => {
    await score(ids.c, ids.delivery, actor.tara, 2)
    const result = await drift(actor.coInstructor)
    assert.deepEqual(result.tas[0].criteria[1], { criterion_id: ids.delivery, scores: 1, total: '2' })
    await score(ids.c, ids.delivery, actor.tara, 4)
  })
})

describe('TA drift: TA view', () => {
  it('shows a TA only themselves, with the instructor totals', async () => {
    const result = await drift(actor.tara)
    assert.equal(result.viewer_role, 'ta')
    assert.deepEqual(result.tas.map(ta => ta.id), [actor.tara])
    assert.equal(result.instructors.length, 2)
  })

  it('shows a TA with no scores as themselves with no criteria', async () => {
    const result = await drift(actor.quiet)
    assert.deepEqual(result.tas.map(ta => [ta.id, ta.criteria]), [[actor.quiet, []]])
  })
})

describe('TA drift: refusals', () => {
  it('refuses a student, another course\'s instructor and a former TA', async () => {
    for (const caller of [actor.student, actor.foreignInstructor, actor.dropped]) {
      await expectSqlState('PT403', drift(caller), 'TA drift is not permitted')
    }
  })

  it('refuses inactive and missing accounts, bad and missing exams', async () => {
    await expectSqlState('PT401', drift(actor.inactive))
    await expectSqlState('PT401', drift(actor.missing))
    await expectSqlState('PT422', drift(actor.professor, '0'))
    await expectSqlState('PT404', drift(actor.professor, exam.missing))
  })

  it('returns empty lists for an exam with no rubric or scores', async () => {
    const empty = '9223372036854775702'
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, 'Synthetic empty exam', true, $3::uuid)`, [empty, course.own, actor.professor])
    const result = await drift(actor.professor, empty)
    assert.deepEqual([result.criteria, result.instructors, result.tas], [[], [], []])
  })
})
