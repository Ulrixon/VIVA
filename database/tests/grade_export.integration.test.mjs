/**
 * Grade export (section 20, task 15.2) in real PostgreSQL/WASM.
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
  studentGraded: uid(13),
  studentResubmitted: uid(14),
  studentRemoved: uid(15),
  studentNoWork: uid(16),
  missing: uid(99),
}
const email = {
  studentA: 'aaron@vt.edu',
  studentB: 'beth@vt.edu',
  studentGraded: 'carla@vt.edu',
  studentResubmitted: 'dmitri@vt.edu',
  studentRemoved: 'eve@vt.edu',
  studentNoWork: 'gina@vt.edu',
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = {
  approved: '9223372036854775600',
  notApproved: '9223372036854775601',
  incomplete: '9223372036854775602',
  noRubric: '9223372036854775603',
  twoGraders: '9223372036854775604',
  noMainGrader: '9223372036854775607',
  nothingApproved: '9223372036854775605',
  foreign: '9223372036854775606',
  missing: '9223372036854775699',
}
let nextSubmission = 3000

function exportGrades(examId = exam.approved, caller = actor.instructor) {
  return db.query('SELECT public.viva_grade_export($1::uuid, $2::bigint) AS result', [caller, examId])
    .then(({ rows }) => rows[0].result)
}

async function expectSqlState(code, call, message) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(call, error => {
      assert.equal(error.code, code, error.message)
      if (message !== undefined) assert.equal(error.message, message)
      return true
    })
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
  }
}

async function addSubmission(examId, studentId, status, { comment = null, isActive = true } = {}) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active, final_comment)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6, $7)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, status, isActive, comment],
  )
  return id
}

async function addCriterion(examId, position, maxPoints) {
  const { rows } = await db.query(
    'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id',
    [examId, position, `Synthetic criterion ${position}`, maxPoints],
  )
  return rows[0].id
}

async function score(submissionId, criterionId, points, grader = actor.instructor) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'overridden')`,
    [submissionId, criterionId, grader, points],
  )
}

async function mainGrader(submissionId, grader = actor.instructor) {
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, false)', [submissionId, grader])
}

async function roster(examId, ...students) {
  for (const student of students) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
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
  // Section 19 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section19 = schema.indexOf('-- 20. SERVER-ONLY GRADE EXPORT')
  assert.ok(section19 > 0)
  await db.exec(schema.slice(section19))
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
  await db.query("UPDATE public.users SET sis_user_id = '900000001' WHERE id = $1::uuid", [actor.studentA])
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
    if (id !== exam.notApproved) {
      await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [id, actor.instructor])
    }
  }
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taGrader', 'ta'], ['secondGrader', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.taGrader])

  // Approved exam: rubric worth 17.5 points.
  const content = await addCriterion(exam.approved, 1, 10)
  const delivery = await addCriterion(exam.approved, 2, 7.5)
  const otherExamCriterion = await addCriterion(exam.incomplete, 1, 5)
  await roster(exam.approved, actor.studentA, actor.studentB, actor.studentGraded, actor.studentResubmitted, actor.studentRemoved, actor.studentNoWork)

  // A: approved; the second grader's scores and a score on another exam's criterion are ignored.
  const a = await addSubmission(exam.approved, actor.studentA, 'approved', { comment: 'Clear answers; cite the lecture next time.' })
  await mainGrader(a)
  await score(a, content, 8)
  await score(a, delivery, 6.5)
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, true)', [a, actor.secondGrader])
  await score(a, content, 2, actor.secondGrader)
  await score(a, delivery, 1, actor.secondGrader)
  await score(a, otherExamCriterion, 5)
  // B: approved, graded by a TA, no comment, no full name.
  const b = await addSubmission(exam.approved, actor.studentB, 'approved')
  await mainGrader(b, actor.taGrader)
  await score(b, content, 10, actor.taGrader)
  await score(b, delivery, 7.5, actor.taGrader)
  // Not exported: graded but not approved; an inactive approved attempt; a removed student; no work.
  const graded = await addSubmission(exam.approved, actor.studentGraded, 'graded')
  await mainGrader(graded)
  await score(graded, content, 9)
  await score(graded, delivery, 7)
  const old = await addSubmission(exam.approved, actor.studentResubmitted, 'approved', { isActive: false })
  await mainGrader(old)
  await score(old, content, 1)
  await score(old, delivery, 1)
  await addSubmission(exam.approved, actor.studentResubmitted, 'graded')
  const removed = await addSubmission(exam.approved, actor.studentRemoved, 'approved')
  await mainGrader(removed)
  await score(removed, content, 3)
  await score(removed, delivery, 3)
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.approved, actor.studentRemoved])

  // Not approved: complete scores, but no grade_approvals row.
  const pending = await addCriterion(exam.notApproved, 1, 10)
  await roster(exam.notApproved, actor.studentA)
  const pendingWork = await addSubmission(exam.notApproved, actor.studentA, 'approved')
  await mainGrader(pendingWork)
  await score(pendingWork, pending, 10)

  // Incomplete: one criterion of two scored.
  await addCriterion(exam.incomplete, 2, 5)
  await roster(exam.incomplete, actor.studentA)
  const partial = await addSubmission(exam.incomplete, actor.studentA, 'approved')
  await mainGrader(partial)
  await score(partial, otherExamCriterion, 5)

  // No rubric, with an approved submission.
  await roster(exam.noRubric, actor.studentA)
  await mainGrader(await addSubmission(exam.noRubric, actor.studentA, 'approved'))

  // Two graders scored the same criterion; the TA is the recorded main
  // grader (the instructor's score is left from before a take-over).
  const both = await addCriterion(exam.twoGraders, 1, 10)
  await roster(exam.twoGraders, actor.studentA)
  const twice = await addSubmission(exam.twoGraders, actor.studentA, 'approved')
  await mainGrader(twice, actor.taGrader)
  await score(twice, both, 7)
  await score(twice, both, 9, actor.taGrader)

  // Complete scores but no recorded main grader.
  const orphan = await addCriterion(exam.noMainGrader, 1, 10)
  await roster(exam.noMainGrader, actor.studentA)
  await score(await addSubmission(exam.noMainGrader, actor.studentA, 'approved'), orphan, 10)

  // Approved exam where no submission is approved yet.
  const unused = await addCriterion(exam.nothingApproved, 1, 4)
  await roster(exam.nothingApproved, actor.studentA)
  const notYet = await addSubmission(exam.nothingApproved, actor.studentA, 'graded')
  await mainGrader(notYet)
  await score(notYet, unused, 4)
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('grade export: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_grade_export(uuid, bigint)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })
})

describe('grade export: approved grades only', () => {
  it('returns the final score and comment of approved active submissions, by email', async () => {
    assert.deepEqual(await exportGrades(), {
      exam_id: exam.approved,
      title: 'Synthetic approved exam',
      points_possible: '17.5',
      students: [
        { email: email.studentA, full_name: 'Fixture studentA', sis_user_id: '900000001', score: '14.5',
          comment: 'Clear answers; cite the lecture next time.' },
        { email: email.studentB, full_name: null, sis_user_id: null, score: '17.5', comment: null },
      ],
    })
  })

  it('counts only the recorded main grader when two graders scored', async () => {
    const result = await exportGrades(exam.twoGraders)
    assert.deepEqual(result.students.map(student => student.score), ['9'])
  })

  it('returns no students when nothing in an approved exam is approved yet', async () => {
    const result = await exportGrades(exam.nothingApproved)
    assert.deepEqual(result.students, [])
    assert.equal(result.points_possible, '4')
  })

  it('records each export in the audit log', async () => {
    await exportGrades()
    const { rows } = await db.query(
      "SELECT actor_user_id, target_type, target_id, new_value FROM public.audit_logs WHERE action = 'grades.exported'",
    )
    assert.deepEqual(rows, [{ actor_user_id: actor.instructor, target_type: 'exam', target_id: exam.approved, new_value: { student_count: 2 } }])
  })
})

describe('grade export: refusals', () => {
  it('refuses an exam whose grades are not approved', async () => {
    await expectSqlState('PT409', () => exportGrades(exam.notApproved), 'Grades for this exam are not approved')
  })

  for (const [name, examId] of [['a missing criterion score', exam.incomplete], ['an exam without a rubric', exam.noRubric],
    ['no recorded main grader', exam.noMainGrader]]) {
    it(`refuses the whole export for ${name}`, async () => {
      await expectSqlState('PT409', () => exportGrades(examId), 'Approved grades are incomplete')
    })
  }

  it('allows only instructors of the course', async () => {
    for (const caller of [actor.taGrader, actor.foreignInstructor, actor.studentA]) {
      await expectSqlState('PT403', () => exportGrades(exam.approved, caller), 'Grade export is not permitted')
    }
    await expectSqlState('PT403', () => exportGrades(exam.foreign), 'Grade export is not permitted')
  })

  it('checks the account, the ID and the exam first', async () => {
    await expectSqlState('PT401', () => exportGrades(exam.approved, actor.inactive))
    await expectSqlState('PT401', () => exportGrades(exam.approved, actor.missing))
    await expectSqlState('PT422', () => exportGrades('0'), 'A positive exam ID is required')
    await expectSqlState('PT404', () => exportGrades(exam.missing), 'Exam not found')
  })

  it('writes no audit row when it refuses', async () => {
    await expectSqlState('PT409', () => exportGrades(exam.notApproved))
    const { rows } = await db.query("SELECT count(*)::int AS n FROM public.audit_logs WHERE action = 'grades.exported'")
    assert.equal(rows[0].n, 0)
  })
})

describe('reviewed summary drafts and the exported comment', () => {
  async function setupReview() {
    const e = exam.notApproved
    const { rows: [row] } = await db.query("UPDATE public.submissions SET status = 'graded' WHERE exam_id = $1 RETURNING id::text", [e])
    const createDraft = async (id, text) => (await db.query(
      'INSERT INTO public.grading_summary_drafts(submission_id,original_text) VALUES ($1,$2) RETURNING id::text',[id,text])).rows[0].id
    const call = async (id, action='read', draft=null, text=null, original=null, who=actor.instructor) =>
      (await db.query('SELECT public.viva_summary_review($1,$2,$3,$4,$5,$6) AS r',[who,id,action,draft,text,original])).rows[0].r
    return {e,id:row.id,createDraft,call}
  }
  it('keeps accepted edits verbatim through approval/export, with an edit audit, and exports an empty discarded comment', async () => {
    const {e,id,createDraft,call} = await setupReview()
    const d = await createDraft(id,'Original summary')
    const exact = 'Strong reasoning, "clear evidence".\nRevisit criterion 2. '
    assert.equal((await call(id)).saved_comment,null)
    assert.equal((await call(id,'accept',d,exact)).decision,'Accepted with edits')
    assert.equal((await call(id)).saved_comment,exact)
    await roster(e,actor.studentB)
    const second = await addSubmission(e,actor.studentB,'graded')
    await mainGrader(second)
    const {rows:[criterion]} = await db.query('SELECT id FROM public.rubric_criteria WHERE exam_id=$1',[e])
    await score(second,criterion.id,6)
    await call(second,'discard',await createDraft(second,'Never export this'))
    assert.equal((await call(second)).saved_comment,null)
    const audit = await db.query("SELECT new_value->>'decision' AS decision FROM public.audit_logs WHERE action='summary.reviewed' ORDER BY id")
    assert.deepEqual(audit.rows.map(r=>r.decision),['Accepted with edits','Discarded'])
    await db.query('SELECT public.viva_grade_approve($1,$2)',[actor.instructor,e])
    const exported = await exportGrades(e)
    assert.deepEqual(exported.students.map(s=>s.comment),[exact,null])
  })
  it('protects prior comments, superseded drafts, approved grades and foreign users', async () => {
    const {id,createDraft,call} = await setupReview()
    const old = await createDraft(id,'First')
    const current = await createDraft(id,'Second')
    await expectSqlState('PT409',()=>call(id,'accept',old,'Overwrite'))
    await expectSqlState('PT403',()=>call(id,'accept',current,'Unauthorized',null,actor.foreignInstructor))
    await expectSqlState('PT403',()=>call(id,'read',null,null,null,actor.studentA))
    await db.query('INSERT INTO public.submission_graders(submission_id,grader_id,is_second_grader) VALUES($1,$2,true)',[id,actor.secondGrader])
    await expectSqlState('PT403',()=>call(id,'read',null,null,null,actor.secondGrader))
    await db.query("UPDATE public.submissions SET final_comment='Earlier comment' WHERE id=$1",[id])
    await expectSqlState('PT409',()=>call(id,'accept',current,'Replace',null))
    assert.equal((await call(id,'discard',current)).saved_comment,'Earlier comment')
    const latest=await createDraft(id,'Original')
    assert.equal((await call(id,'accept',latest,'Original','Earlier comment')).decision,'Accepted')
    const locked=await createDraft(id,'Too late')
    await db.query("UPDATE public.submissions SET status='approved' WHERE id=$1",[id])
    await expectSqlState('PT409',()=>call(id,'accept',locked,'Too late','Original'))
  })
})
