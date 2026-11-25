/**
 * Double grading reads (section 31, tasks 20.2 and 20.4) in real PostgreSQL/WASM.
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
  taMain: uid(3),
  taSecond: uid(4),
  taExamGrader: uid(5),
  taOther: uid(6),
  foreignInstructor: uid(7),
  inactive: uid(8),
  studentA: uid(11),
  studentB: uid(12),
  studentC: uid(13),
  studentRemoved: uid(15),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { main: '9223372036854775600', noRubric: '9223372036854775601' }
const criterion = {}
const submission = {}
let nextSubmission = 7000

const read = (submissionId, caller = actor.instructor) =>
  db.query('SELECT public.viva_double_grading_read($1::uuid, $2::bigint) AS result', [caller, submissionId])
    .then(({ rows }) => rows[0].result)
const finished = (submissionId, grader) =>
  db.query('SELECT public.viva_grader_finished($1::bigint, $2::uuid) AS result', [submissionId, grader])
    .then(({ rows }) => rows[0].result)

function submit(caller, submissionId, criterionId, points, { comment = null, intervals = null } = {}) {
  return db.query(
    `SELECT public.viva_score_submit($1::uuid, $2::bigint, $3::bigint, $4::numeric, 'overridden', $5, NULL, NULL, false, $6::jsonb) AS result`,
    [caller, submissionId, criterionId, points, comment, intervals === null ? null : JSON.stringify(intervals)],
  )
}

// The read writes nothing, so a refused call needs no rollback.
async function expectSqlState(code, run, message) {
  await assert.rejects(run, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

async function addSubmission(examId, studentId, { isActive = true } = {}) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, isActive],
  )
  return id
}

async function grader(submissionId, who, second = false) {
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, $3)',
    [submissionId, who, second])
}

const byId = result => Object.fromEntries(result.graders.map(g => [g.grader_id, g]))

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
  // Section 31 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section31 = schema.indexOf('-- 31. SERVER-ONLY DOUBLE GRADING READ')
  assert.ok(section31 > 0)
  await db.exec(schema.slice(section31))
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
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taMain', 'ta'], ['taSecond', 'ta'],
    ['taExamGrader', 'ta'], ['taOther', 'ta'], ['studentA', 'student']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query("INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, 'instructor')", [course.foreign, actor.foreignInstructor])
  // taExamGrader may grade the exam, but is not a grader of any submission below.
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [exam.main, actor.taExamGrader])

  for (const [key, position, points] of [['content', 1, 10], ['delivery', 2, 5]]) {
    const { rows } = await db.query(
      'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id',
      [exam.main, position, `Synthetic ${key}`, points])
    criterion[key] = String(rows[0].id)
  }
  for (const student of [actor.studentA, actor.studentB, actor.studentC, actor.studentRemoved]) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [exam.main, student])
  }
  await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [exam.noRubric, actor.studentA])

  // A: TA main grader and TA second grader (task 20.1 assigns the second).
  submission.a = await addSubmission(exam.main, actor.studentA)
  await grader(submission.a, actor.taMain)
  await grader(submission.a, actor.taSecond, true)
  // B: the instructor is the main grader, with a TA second grader.
  submission.b = await addSubmission(exam.main, actor.studentB)
  await grader(submission.b, actor.instructor)
  await grader(submission.b, actor.taSecond, true)
  // C: one grader only.
  submission.c = await addSubmission(exam.main, actor.studentC)
  await grader(submission.c, actor.taMain)
  submission.inactive = await addSubmission(exam.main, actor.studentC, { isActive: false })
  await grader(submission.inactive, actor.taMain)
  submission.removed = await addSubmission(exam.main, actor.studentRemoved)
  await grader(submission.removed, actor.taMain)
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.main, actor.studentRemoved])
  submission.noRubric = await addSubmission(exam.noRubric, actor.studentA)
  await grader(submission.noRubric, actor.taMain)

  await submit(actor.taMain, submission.a, criterion.content, 8, {
    comment: 'Main grader comment', intervals: [{ start_ms: 1000, end_ms: 2500, criterion_id: criterion.content, note: 'Main evidence' }],
  })
  await submit(actor.taMain, submission.a, criterion.delivery, 4)
  await submit(actor.taSecond, submission.a, criterion.content, 6, {
    comment: 'Second grader comment', intervals: [{ start_ms: 3000, end_ms: 4000, criterion_id: null, note: null }],
  })
})

describe('double grading: storage per grader (task 20.2)', () => {
  it('keeps both graders’ scores for the same criterion', async () => {
    const { rows } = await db.query(
      `SELECT grader_id, points::text AS points, comment FROM public.criterion_scores
       WHERE submission_id = $1::bigint AND criterion_id = $2::bigint ORDER BY points DESC`, [submission.a, criterion.content])
    assert.deepEqual(rows, [
      { grader_id: actor.taMain, points: '8.00', comment: 'Main grader comment' },
      { grader_id: actor.taSecond, points: '6.00', comment: 'Second grader comment' },
    ])
  })

  it('a second grader saving again changes only their own row', async () => {
    await submit(actor.taSecond, submission.a, criterion.content, 7, { comment: 'Second grader comment' })
    const { rows } = await db.query(
      `SELECT grader_id, points::text AS points FROM public.criterion_scores
       WHERE submission_id = $1::bigint AND criterion_id = $2::bigint ORDER BY grader_id`, [submission.a, criterion.content])
    assert.deepEqual(rows, [{ grader_id: actor.taMain, points: '8.00' }, { grader_id: actor.taSecond, points: '7.00' }])
  })
})

describe('double grading: finished', () => {
  it('needs a score on every criterion', async () => {
    assert.equal(await finished(submission.a, actor.taMain), true)
    assert.equal(await finished(submission.a, actor.taSecond), false)
    assert.equal(await finished(submission.a, actor.taOther), false)
  })

  it('is false for an exam with no rubric', async () => {
    assert.equal(await finished(submission.noRubric, actor.taMain), false)
  })
})

describe('double grading: blind until both finish (task 20.2)', () => {
  it('a main grader sees only their own scores while the second grader is unfinished', async () => {
    const result = await read(submission.a, actor.taMain)
    assert.equal(result.submission_id, submission.a)
    assert.equal(result.exam_id, exam.main)
    assert.equal(result.double_graded, true)
    assert.equal(result.complete, false)
    assert.deepEqual(result.criteria, [
      { id: criterion.content, name: 'Synthetic content', max_points: '10' },
      { id: criterion.delivery, name: 'Synthetic delivery', max_points: '5' },
    ])
    assert.deepEqual(result.graders.map(g => [g.grader_id, g.role, g.is_caller, g.finished, g.hidden]), [
      [actor.taMain, 'main', true, true, false],
      [actor.taSecond, 'second', false, false, true],
    ])
    const [own, other] = result.graders
    assert.deepEqual(own.scores.map(s => [s.criterion_id, s.points, s.decision, s.comment]), [
      [criterion.content, '8', 'overridden', 'Main grader comment'],
      [criterion.delivery, '4', 'overridden', null],
    ])
    assert.match(own.scores[0].updated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    assert.deepEqual(own.intervals, [{ start_ms: 1000, end_ms: 2500, criterion_id: criterion.content, note: 'Main evidence' }])
    assert.equal(other.scores, null)
    assert.equal(other.intervals, null)
    assert.ok(!JSON.stringify(result).includes('Second grader comment'))
  })

  it('a second grader sees only their own scores', async () => {
    const result = await read(submission.a, actor.taSecond)
    const graders = byId(result)
    assert.equal(graders[actor.taMain].hidden, true)
    assert.equal(graders[actor.taMain].scores, null)
    assert.equal(graders[actor.taSecond].hidden, false)
    assert.deepEqual(graders[actor.taSecond].scores.map(s => [s.criterion_id, s.points]), [[criterion.content, '7']])
    assert.ok(!JSON.stringify(result).includes('Main grader comment'))
    assert.ok(!JSON.stringify(result).includes('Main evidence'))
  })

  it('an instructor who is not a grader sees both before they finish', async () => {
    const result = await read(submission.a)
    assert.equal(result.complete, false)
    assert.deepEqual(result.graders.map(g => [g.is_caller, g.hidden, g.scores.length]), [[false, false, 2], [false, false, 1]])
  })

  it('an instructor who is a grader is blind too', async () => {
    await submit(actor.instructor, submission.b, criterion.content, 9)
    await submit(actor.instructor, submission.b, criterion.delivery, 5)
    const graders = byId(await read(submission.b))
    assert.equal(graders[actor.instructor].hidden, false)
    assert.equal(graders[actor.taSecond].hidden, true)
  })

  it('reveals both once every grader has finished', async () => {
    await submit(actor.taSecond, submission.a, criterion.delivery, 5)
    for (const caller of [actor.taMain, actor.taSecond, actor.instructor]) {
      const result = await read(submission.a, caller)
      assert.equal(result.complete, true)
      assert.deepEqual(result.graders.map(g => [g.finished, g.hidden]), [[true, false], [true, false]], caller)
    }
    const graders = byId(await read(submission.a, actor.taMain))
    assert.deepEqual(graders[actor.taSecond].scores.map(s => [s.points, s.comment]), [['7', 'Second grader comment'], ['5', null]])
    assert.deepEqual(graders[actor.taSecond].intervals, [{ start_ms: 3000, end_ms: 4000, criterion_id: null, note: null }])
  })

  it('a submission with one grader is not double graded and hides nothing', async () => {
    await submit(actor.taMain, submission.c, criterion.content, 3)
    const result = await read(submission.c, actor.taMain)
    assert.equal(result.double_graded, false)
    assert.equal(result.complete, false)
    assert.deepEqual(result.graders.map(g => [g.grader_id, g.role, g.finished, g.hidden]), [[actor.taMain, 'main', false, false]])
  })

  it('a grader whose claim was taken over is no longer listed', async () => {
    await db.query(
      `SELECT public.viva_score_submit($1::uuid, $2::bigint, $3::bigint, 2, 'overridden', NULL, NULL, NULL, true, NULL)`,
      [actor.instructor, submission.c, criterion.content])
    const result = await read(submission.c)
    assert.deepEqual(result.graders.map(g => [g.grader_id, g.role]), [[actor.instructor, 'main']])
  })
})

describe('double grading: permissions (task 20.4)', () => {
  it('refuses a TA who is not a grader of the submission', async () => {
    for (const caller of [actor.taOther, actor.taExamGrader]) {
      await expectSqlState('PT403', () => read(submission.a, caller), 'Double grading is not permitted')
    }
  })

  it('refuses a TA who grades another submission only', async () => {
    await expectSqlState('PT403', () => read(submission.b, actor.taMain))
  })

  it('refuses students, other courses’ instructors and people outside the course', async () => {
    for (const caller of [actor.studentA, actor.foreignInstructor, actor.studentB]) {
      await expectSqlState('PT403', () => read(submission.a, caller))
    }
  })

  it('refuses inactive submissions and students removed from the roster', async () => {
    for (const id of [submission.inactive, submission.removed]) {
      await expectSqlState('PT403', () => read(id, actor.taMain))
      await expectSqlState('PT403', () => read(id))
    }
  })

  it('maps account, ID and missing-submission errors', async () => {
    await expectSqlState('PT401', () => read(submission.a, actor.inactive))
    await expectSqlState('PT401', () => read(submission.a, actor.missing))
    await expectSqlState('PT422', () => read('0'))
    await expectSqlState('PT404', () => read('9223372036854775807'), 'Submission not found')
  })

  it('writes no audit row', async () => {
    const before = (await db.query('SELECT count(*)::int AS n FROM public.audit_logs')).rows[0].n
    await read(submission.a)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.audit_logs')).rows[0].n, before)
  })

  it('functions are executable by service_role only', async () => {
    for (const fn of ['public.viva_double_grading_read(uuid, bigint)', 'public.viva_grader_finished(bigint, uuid)']) {
      const { rows } = await db.query(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [fn])
      assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true }, fn)
    }
  })

  it('browsers cannot read other graders’ scores directly', async () => {
    const { rows } = await db.query(
      `SELECT has_table_privilege('anon', 'public.criterion_scores', 'SELECT') AS anon,
              (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.criterion_scores'::regclass) AS rls`)
    assert.deepEqual(rows[0], { anon: false, rls: true })
  })
})

describe('instructor disagreement view', () => {
  const review = async (sub=null, who=actor.instructor) => (await db.query(
    'SELECT public.viva_disagreement_review($1,$2,$3) AS r',[who,exam.main,sub])).rows[0].r
  it('ranks completed current pairs by the absolute total gap and protects unfinished pairs', async () => {
    await expectSqlState('PT404',()=>review(submission.b))
    await expectSqlState('PT403',()=>review(null,actor.foreignInstructor))
    await expectSqlState('PT403',()=>review(null,actor.taMain))
    await db.exec('BEGIN')
    try {
      // Set up the scored pairs even when this suite runs on its own.
      await submit(actor.taSecond, submission.a, criterion.content, 7)
      await submit(actor.taSecond, submission.a, criterion.delivery, 5)
      await submit(actor.instructor, submission.b, criterion.content, 9)
      await submit(actor.instructor, submission.b, criterion.delivery, 5)
      assert.deepEqual((await review()).pairs.map(p => [p.submission_id, p.gap]), [[submission.a, '0']])
      await submit(actor.taSecond,submission.b,criterion.content,2)
      await submit(actor.taSecond,submission.b,criterion.delivery,3)
      const result=await review()
      assert.deepEqual(result.pairs.map(p=>[p.submission_id,p.gap]),[[submission.b,'9'],[submission.a,'0']])
      const {rows:[seg]}=await db.query("INSERT INTO public.transcript_segments(submission_id,segment_no,start_ms,end_ms,raw_speaker,speaker,text) VALUES($1,1,0,1000,'A','student','Links the observation') RETURNING id",[submission.b])
      const {rows:[suggestion]}=await db.query("INSERT INTO public.ai_suggestions(submission_id,criterion_id,suggested_points,status,model_name,prompt_version) VALUES($1,$2,2,'supported','test','1') RETURNING id",[submission.b,criterion.content])
      await db.query('INSERT INTO public.ai_suggestion_citations(submission_id,suggestion_id,segment_id) VALUES($1,$2,$3)',[submission.b,suggestion.id,seg.id])
      await db.query('UPDATE public.criterion_scores SET ai_suggestion_id=$1 WHERE submission_id=$2 AND criterion_id=$3 AND grader_id=$4',[suggestion.id,submission.b,criterion.content,actor.taSecond])
      const opened=await review(submission.b)
      assert.equal(opened.detail.complete,true)
      assert.deepEqual(opened.citations,[{suggestion_id:String(suggestion.id),criterion_id:criterion.content,segment_id:String(seg.id),start_ms:0,text:'Links the observation'}])
      await db.query("UPDATE public.transcript_segments SET speaker='examiner' WHERE id=$1",[seg.id])
      assert.deepEqual((await review(submission.b)).citations,[])
    } finally {await db.exec('ROLLBACK')}
  })
})
