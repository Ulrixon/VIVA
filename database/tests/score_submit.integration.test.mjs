/**
 * Score save with one main grader per submission (section 21, task 12.1)
 * in real PostgreSQL/WASM.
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
  coInstructor: uid(2),
  taGrader: uid(3),
  taOther: uid(4),
  taDemoted: uid(5),
  foreignInstructor: uid(6),
  inactive: uid(8),
  secondGrader: uid(9),
  taBySubmission: uid(10),
  studentA: uid(11),
  studentB: uid(12),
  studentRemoved: uid(15),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { open: '9223372036854775500', approved: '9223372036854775501', other: '9223372036854775502' }
const submission = { a: '4001', b: '4002', aOld: '4003', removed: '4004', approved: '4005', missing: '4999' }
const criterion = {}
let suggestion

function submit(fields = {}) {
  const f = { caller: actor.instructor, submissionId: submission.a, criterionId: criterion.content, points: '8.5',
    decision: 'overridden', comment: null, suggestionId: null, timeSpent: null, takeOver: false, intervals: null, ...fields }
  return db.query(
    `SELECT public.viva_score_submit($1::uuid, $2::bigint, $3::bigint, $4::numeric, $5, $6, $7::bigint, $8::integer, $9, $10::jsonb) AS result`,
    [f.caller, f.submissionId, f.criterionId, f.points, f.decision, f.comment, f.suggestionId, f.timeSpent, f.takeOver,
      f.intervals === null ? null : JSON.stringify(f.intervals)],
  ).then(({ rows }) => rows[0].result)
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

async function graders(submissionId = submission.a) {
  const { rows } = await db.query(
    'SELECT grader_id, is_second_grader FROM public.submission_graders WHERE submission_id = $1::bigint ORDER BY is_second_grader, grader_id',
    [submissionId],
  )
  return rows
}

async function audit(action) {
  const { rows } = await db.query(
    'SELECT actor_user_id, old_value, new_value, time_spent_ms FROM public.audit_logs WHERE action = $1 ORDER BY id', [action],
  )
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
  // Section 20 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section20 = schema.indexOf('-- 21. SERVER-ONLY SCORE SAVE')
  assert.ok(section20 > 0)
  await db.exec(schema.slice(section20))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name.toLowerCase()}@vt.edu`])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.coInstructor, actor.foreignInstructor, actor.inactive]])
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
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`,
      [id, course.own, actor.instructor],
    )
  }
  for (const [name, role] of [['instructor', 'instructor'], ['coInstructor', 'instructor'], ['inactive', 'instructor'],
    ['taGrader', 'ta'], ['taOther', 'ta'], ['taDemoted', 'student'], ['secondGrader', 'ta'], ['taBySubmission', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  // taOther grades the other exam only; taDemoted keeps a stale grader row.
  for (const [examId, grader] of [[exam.open, actor.taGrader], [exam.open, actor.taDemoted], [exam.other, actor.taOther], [exam.approved, actor.taGrader]]) {
    await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [examId, grader])
  }
  for (const [examId, student] of [[exam.open, actor.studentA], [exam.open, actor.studentB], [exam.open, actor.studentRemoved], [exam.approved, actor.studentA]]) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
  for (const [id, examId, student, active] of [
    [submission.aOld, exam.open, actor.studentA, false], [submission.a, exam.open, actor.studentA, true],
    [submission.b, exam.open, actor.studentB, true], [submission.removed, exam.open, actor.studentRemoved, true],
    [submission.approved, exam.approved, actor.studentA, true],
  ]) {
    await db.query(
      `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`,
      [id, examId, student, `synthetic/videos/${id}.webm`, active],
    )
  }
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.open, actor.studentRemoved])
  for (const [name, examId, max] of [['content', exam.open, 10], ['delivery', exam.open, 7.5], ['otherExam', exam.other, 5], ['approvedExam', exam.approved, 5]]) {
    const { rows } = await db.query('INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id::text',
      [examId, Object.keys(criterion).length + 1, name, max])
    criterion[name] = rows[0].id
  }
  const { rows } = await db.query(
    `INSERT INTO public.ai_suggestions (submission_id, criterion_id, suggested_points, status, model_name, prompt_version)
     VALUES ($1::bigint, $2::bigint, 8, 'supported', 'synthetic-model', 'v1') RETURNING id::text`, [submission.a, criterion.content])
  suggestion = rows[0].id
  // secondGrader checks submission A; taBySubmission is assigned to B only.
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, true)', [submission.a, actor.secondGrader])
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, false)', [submission.b, actor.taBySubmission])
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('score save: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
      ['public.viva_score_submit(uuid, bigint, bigint, numeric, text, text, bigint, integer, boolean, jsonb)'],
    )
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })
})

describe('score save: one main grader per submission', () => {
  it('makes the first main scorer the main grader and returns the score', async () => {
    const result = await submit({ comment: '  Explained push/pop.  ', suggestionId: suggestion, timeSpent: 41000 })
    assert.match(result.score_id, /^[1-9][0-9]*$/)
    assert.match(result.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    const { score_id, created_at, updated_at, ...rest } = result
    assert.deepEqual(rest, {
      submission_id: submission.a, criterion_id: criterion.content, grader_id: actor.instructor, is_main_grader: true,
      points: '8.50', decision: 'overridden', comment: 'Explained push/pop.', ai_suggestion_id: suggestion,
    })
    assert.deepEqual(await graders(), [
      { grader_id: actor.instructor, is_second_grader: false }, { grader_id: actor.secondGrader, is_second_grader: true },
    ])
    assert.equal((await audit('grading.claimed')).length, 1)
    assert.deepEqual(await audit('score.overridden'), [{
      actor_user_id: actor.instructor, old_value: null, time_spent_ms: 41000,
      new_value: { points: '8.5', decision: 'overridden', comment: 'Explained push/pop.' },
    }])
  })

  it('lets the main grader change a score, keeping the old value in the audit row', async () => {
    await submit()
    await submit({ points: 9, decision: 'annotated', comment: '   ' })
    const { rows } = await db.query('SELECT points::text, decision, comment FROM public.criterion_scores')
    assert.deepEqual(rows, [{ points: '9.00', decision: 'annotated', comment: null }])
    assert.deepEqual((await audit('score.annotated'))[0].old_value, { points: '8.5', decision: 'overridden', comment: null })
    assert.equal((await audit('grading.claimed')).length, 1)
  })

  it('refuses main scores from every other grader', async () => {
    await submit({ caller: actor.taGrader })
    await expectSqlState('PT409', () => submit({ criterionId: criterion.delivery, points: 5 }), 'Submission is graded by another grader')
    await expectSqlState('PT409', () => submit({ caller: actor.coInstructor }), 'Submission is graded by another grader')
    await expectSqlState('PT409', () => submit({ caller: actor.taGrader, submissionId: submission.b }), 'Submission is graded by another grader')
  })

  it('treats a TA assigned to the submission as its main grader before they score', async () => {
    await expectSqlState('PT409', () => submit({ submissionId: submission.b }), 'Submission is graded by another grader')
    assert.equal((await submit({ caller: actor.taBySubmission, submissionId: submission.b })).is_main_grader, true)
  })

  it('lets an instructor take over; the earlier scores stay but no longer count', async () => {
    await submit({ caller: actor.taGrader, points: 4 })
    const result = await submit({ takeOver: true, points: 6 })
    assert.equal(result.is_main_grader, true)
    assert.deepEqual(await graders(), [
      { grader_id: actor.instructor, is_second_grader: false }, { grader_id: actor.secondGrader, is_second_grader: true },
    ])
    assert.deepEqual(await audit('grading.taken_over'), [{
      actor_user_id: actor.instructor, old_value: { grader_id: actor.taGrader }, new_value: { grader_id: actor.instructor }, time_spent_ms: null,
    }])
    const { rows } = await db.query('SELECT grader_id, points::text FROM public.criterion_scores ORDER BY points')
    assert.deepEqual(rows, [{ grader_id: actor.taGrader, points: '4.00' }, { grader_id: actor.instructor, points: '6.00' }])
    // The TA can no longer save main scores.
    await expectSqlState('PT409', () => submit({ caller: actor.taGrader }), 'Submission is graded by another grader')
  })

  it('allows take-over by instructors only', async () => {
    await submit()
    await expectSqlState('PT403', () => submit({ caller: actor.taGrader, takeOver: true }), 'Scoring is not permitted')
  })

  it('lets a second grader score without claiming or blocking the main grader', async () => {
    const second = await submit({ caller: actor.secondGrader, points: 3 })
    assert.equal(second.is_main_grader, false)
    assert.deepEqual(await graders(), [{ grader_id: actor.secondGrader, is_second_grader: true }])
    assert.equal((await submit({ caller: actor.taGrader })).is_main_grader, true)
    assert.equal((await submit({ caller: actor.secondGrader, points: 4 })).is_main_grader, false)
  })
})

describe('score save: refusals', () => {
  it('checks the account first', async () => {
    await expectSqlState('PT401', () => submit({ caller: actor.inactive }))
    await expectSqlState('PT401', () => submit({ caller: actor.missing }))
  })

  it('refuses a missing submission', async () => {
    await expectSqlState('PT404', () => submit({ submissionId: submission.missing }), 'Submission not found')
  })

  it('refuses callers who may not score it', async () => {
    for (const caller of [actor.studentA, actor.taOther, actor.taDemoted, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => submit({ caller }), 'Scoring is not permitted')
    }
  })

  it('refuses an older attempt and a removed student', async () => {
    await expectSqlState('PT403', () => submit({ submissionId: submission.aOld }), 'Scoring is not permitted')
    await expectSqlState('PT403', () => submit({ submissionId: submission.removed }), 'Scoring is not permitted')
  })

  it('refuses scores once grades are approved', async () => {
    await expectSqlState('PT409', () => submit({ submissionId: submission.approved, criterionId: criterion.approvedExam, points: 5 }),
      'Grades for this exam are approved')
  })

  it('refuses values that do not fit the submission', async () => {
    await expectSqlState('PT422', () => submit({ criterionId: criterion.otherExam }), 'Criterion is not in this exam')
    await expectSqlState('PT422', () => submit({ points: '10.01' }), 'Points exceed the criterion maximum')
    await expectSqlState('PT422', () => submit({ criterionId: criterion.delivery, points: 5, suggestionId: suggestion }),
      'Suggestion is not for this submission and criterion')
  })

  it('refuses malformed values', async () => {
    await expectSqlState('PT422', () => submit({ submissionId: '0' }), 'Positive submission and criterion IDs are required')
    await expectSqlState('PT422', () => submit({ decision: 'approved' }), 'Decision must be accepted, overridden or annotated')
    for (const fields of [{ points: '8.555' }, { points: '-1' }, { points: null }, { timeSpent: -1 }]) {
      await expectSqlState('PT422', () => submit(fields), 'Points or time spent are invalid')
    }
  })

  it('saves nothing when it refuses', async () => {
    await expectSqlState('PT422', () => submit({ criterionId: criterion.otherExam }))
    const { rows } = await db.query('SELECT (SELECT count(*) FROM public.criterion_scores)::int + (SELECT count(*) FROM public.audit_logs)::int AS n')
    assert.equal(rows[0].n, 0)
    assert.deepEqual(await graders(), [{ grader_id: actor.secondGrader, is_second_grader: true }])
  })
})

async function intervals(grader = actor.instructor, submissionId = submission.a) {
  const { rows } = await db.query(
    `SELECT start_ms, end_ms, criterion_id::text, note FROM public.grader_intervals
     WHERE submission_id = $1::bigint AND grader_id = $2::uuid ORDER BY start_ms`, [submissionId, grader])
  return rows
}

describe('score save: marked intervals (task 12.2)', () => {
  const mark = (fields = {}) => ({ start_ms: 1000, end_ms: 2500, criterion_id: null, note: null, ...fields })

  it('saves the set and replaces it on replay', async () => {
    await submit({ intervals: [mark({ criterion_id: criterion.content, note: '  Explains LIFO  ' }), mark({ start_ms: 0, end_ms: 500, note: '   ' })] })
    assert.deepEqual(await intervals(), [
      { start_ms: 0, end_ms: 500, criterion_id: null, note: null },
      { start_ms: 1000, end_ms: 2500, criterion_id: criterion.content, note: 'Explains LIFO' },
    ])
    await submit({ intervals: [mark({ start_ms: 3000, end_ms: 4000 })] })
    assert.deepEqual(await intervals(), [{ start_ms: 3000, end_ms: 4000, criterion_id: null, note: null }])
  })

  it('keeps saved intervals when intervals is omitted', async () => {
    await submit({ intervals: [mark()] })
    await submit({ points: 9 })
    assert.equal((await intervals()).length, 1)
  })

  it('clears them with an empty list', async () => {
    await submit({ intervals: [mark()] })
    await submit({ intervals: [] })
    assert.deepEqual(await intervals(), [])
  })

  it("keeps each grader's intervals separate", async () => {
    await submit({ intervals: [mark()] })
    await submit({ caller: actor.secondGrader, intervals: [mark({ start_ms: 5 })] })
    await submit({ intervals: [] })
    assert.deepEqual(await intervals(), [])
    assert.equal((await intervals(actor.secondGrader)).length, 1)
  })

  it('refuses invalid intervals', async () => {
    for (const bad of [
      [mark({ end_ms: 1000 })], [mark({ start_ms: -1 })], [mark({ start_ms: '5' })], [mark({ start_ms: 1.5 })],
      [mark({ end_ms: 2147483648 })], [mark({ criterion_id: criterion.otherExam })], [mark({ note: 'x'.repeat(501) })],
      [mark({ note: 5 })], [{ start_ms: 1 }], ['x'], { start_ms: 1, end_ms: 2 }, Array.from({ length: 101 }, () => mark()),
    ]) {
      await expectSqlState('PT422', () => submit({ intervals: bad }), 'Intervals are invalid for this submission')
    }
  })

  it('records the intervals before and after in the audit row (task 12.5)', async () => {
    await submit({ intervals: [mark({ criterion_id: criterion.content, note: ' First ' })] })
    await submit({ points: 9, decision: 'annotated', intervals: [mark({ start_ms: 3000, end_ms: 4000 }), mark({ start_ms: 0, end_ms: 500 })] })
    const [first] = await audit('score.overridden')
    assert.deepEqual(first.old_value, { intervals: [] })
    assert.deepEqual(first.new_value.intervals, [{ start_ms: 1000, end_ms: 2500, criterion_id: criterion.content, note: 'First' }])
    const [second] = await audit('score.annotated')
    assert.deepEqual(second.old_value, {
      points: '8.5', decision: 'overridden', comment: null,
      intervals: [{ start_ms: 1000, end_ms: 2500, criterion_id: criterion.content, note: 'First' }],
    })
    assert.deepEqual(second.new_value.intervals, [
      { start_ms: 0, end_ms: 500, criterion_id: null, note: null },
      { start_ms: 3000, end_ms: 4000, criterion_id: null, note: null },
    ])
  })

  it('records a cleared set, and no intervals key when intervals is omitted', async () => {
    await submit({ intervals: [mark()] })
    await submit({ decision: 'annotated', intervals: [] })
    await submit({ decision: 'accepted' })
    const [cleared] = await audit('score.annotated')
    assert.equal(cleared.old_value.intervals.length, 1)
    assert.deepEqual(cleared.new_value.intervals, [])
    const [kept] = await audit('score.accepted')
    assert.equal('intervals' in kept.old_value, false)
    assert.equal('intervals' in kept.new_value, false)
  })

  it('writes no intervals when it refuses', async () => {
    await expectSqlState('PT403', () => submit({ caller: actor.studentA, intervals: [mark()] }))
    await expectSqlState('PT409', () => submit({ submissionId: submission.approved, criterionId: criterion.approvedExam, points: 5, intervals: [mark()] }))
    const { rows } = await db.query('SELECT count(*)::int AS n FROM public.grader_intervals')
    assert.equal(rows[0].n, 0)
  })
})

describe('score save and grade export together', () => {
  it('exports only the main grader after a take-over', async () => {
    await submit({ caller: actor.taGrader, points: 2 })
    await submit({ caller: actor.taGrader, criterionId: criterion.delivery, points: 2 })
    await submit({ caller: actor.secondGrader, points: 1 })
    await submit({ caller: actor.secondGrader, criterionId: criterion.delivery, points: 1 })
    await submit({ takeOver: true, points: 9 })
    await db.query("UPDATE public.submissions SET status = 'approved' WHERE id = $1::bigint", [submission.a])
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    const exportOpen = () => db.query('SELECT public.viva_grade_export($1::uuid, $2::bigint) AS result', [actor.instructor, exam.open])
    // The instructor has scored one of two criteria since taking over.
    await expectSqlState('PT409', exportOpen, 'Approved grades are incomplete')
    await db.query('DELETE FROM public.grade_approvals WHERE exam_id = $1::bigint', [exam.open])
    await submit({ criterionId: criterion.delivery, points: 7 })
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    const { rows } = await exportOpen()
    assert.deepEqual(rows[0].result.students.map(student => student.score), ['16'])
  })
})
