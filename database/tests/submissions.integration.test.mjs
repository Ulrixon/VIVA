/**
 * Submission reads (section 18, task 11.1) in real PostgreSQL/WASM.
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
  adminOutside: uid(7),
  inactive: uid(8),
  // Students; emails sort as listed below, which differs from submission ID order.
  studentA: uid(11),
  studentB: uid(12),
  studentC: uid(13),
  studentD: uid(14),
  studentRemoved: uid(15),
  studentNowTa: uid(16),
  studentNoWork: uid(17),
  missing: uid(99),
}
const email = {
  studentA: 'aaron@vt.edu',
  studentB: 'beth@vt.edu',
  studentC: 'carla@vt.edu',
  studentD: 'dmitri@vt.edu',
  studentRemoved: 'eve@vt.edu',
  studentNowTa: 'farah@vt.edu',
  studentNoWork: 'gina@vt.edu',
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = {
  main: '9223372036854775700',
  empty: '9223372036854775701',
  ungraded: '9223372036854775702',
  foreign: '9223372036854775703',
  missing: '9223372036854775704',
}
// Submission IDs deliberately out of email order.
const submission = {
  d: '2001',
  b: '2002',
  a: '2003',
  aOld: '2004',
  c: '2005',
  removed: '2006',
  nowTa: '2007',
  ungraded: '2008',
  missing: '2999',
}

async function jsonRpc(sql, values) {
  const { rows } = await db.query(`SELECT ${sql} AS result`, values)
  return rows[0].result
}

function listClass(examId = exam.main, caller = actor.instructor, limit = 100, after = null) {
  return jsonRpc('public.viva_class_submissions_list($1::uuid, $2::bigint, $3::integer, $4::text, $5::uuid)',
    [caller, examId, limit, after?.email ?? null, after?.student_id ?? null])
}

function readOne(submissionId, caller = actor.instructor) {
  return jsonRpc('public.viva_submission_read($1::uuid, $2::bigint)', [caller, submissionId])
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

async function addSubmission(id, examId, studentId, fields = {}) {
  await db.query(
    `INSERT INTO public.submissions
       (id, exam_id, student_id, video_r2_key, report_r2_key, duration_ms, status, error_message, is_active, final_comment, uploaded_at)
     OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, fields.report ? `synthetic/reports/${id}.pdf` : null,
      fields.durationMs ?? null, fields.status ?? 'uploaded', fields.errorMessage ?? null, fields.isActive ?? true,
      'Synthetic final comment', fields.uploadedAt ?? '2026-10-20T10:00:00-04:00'],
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
  // Section 18 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section18 = schema.indexOf('-- 18. SERVER-ONLY SUBMISSION READS')
  assert.ok(section18 > 0)
  await db.exec(schema.slice(section18))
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
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])", [[actor.instructor, actor.coInstructor, actor.foreignInstructor]])
  await db.query("UPDATE public.users SET role = 'admin' WHERE id = $1::uuid", [actor.adminOutside])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query('UPDATE public.users SET full_name = NULL WHERE id = $1::uuid', [actor.studentB])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.instructor],
  )
  for (const id of Object.values(exam)) {
    if (id === exam.missing) continue
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`,
      [id, id === exam.foreign ? course.foreign : course.own, actor.instructor],
    )
  }
  // Rostering a student enrolls them as 'student' (trigger), so staff
  // enrollments are added first and students are enrolled by the roster.
  for (const [name, role] of [
    ['instructor', 'instructor'], ['coInstructor', 'instructor'], ['inactive', 'instructor'],
    ['taGrader', 'ta'], ['taOther', 'ta'], ['taDemoted', 'student'],
  ]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  // taDemoted keeps a stale grader row after losing the TA course role.
  for (const grader of [actor.taGrader, actor.taDemoted]) {
    for (const examId of [exam.main, exam.empty]) {
      await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [examId, grader])
    }
  }
  for (const name of ['studentA', 'studentB', 'studentC', 'studentD', 'studentRemoved', 'studentNowTa', 'studentNoWork']) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [exam.main, actor[name]])
  }
  await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [exam.ungraded, actor.studentA])

  await addSubmission(submission.d, exam.main, actor.studentD, { status: 'graded', durationMs: 61000, report: true })
  await addSubmission(submission.b, exam.main, actor.studentB, { status: 'uploaded' })
  await addSubmission(submission.aOld, exam.main, actor.studentA, { status: 'error', errorMessage: 'Transcription failed', isActive: false })
  await addSubmission(submission.a, exam.main, actor.studentA, { status: 'ready_for_grading', report: true, uploadedAt: '2026-10-21T09:30:00Z' })
  await addSubmission(submission.c, exam.main, actor.studentC, { status: 'error', errorMessage: 'Transcription failed' })
  await addSubmission(submission.removed, exam.main, actor.studentRemoved)
  await addSubmission(submission.nowTa, exam.main, actor.studentNowTa)
  await addSubmission(submission.ungraded, exam.ungraded, actor.studentA)

  // Pending invites are counted, never listed; cancelled ones are not counted.
  await db.query(
    `INSERT INTO public.roster_invites (exam_id, email, status) VALUES
       ($1::bigint, 'pending.one@vt.edu', 'pending'), ($1::bigint, 'pending.two@vt.edu', 'pending'),
       ($1::bigint, 'cancelled@vt.edu', 'cancelled')`,
    [exam.main],
  )

  // Changes made after submitting: a removed student and a student who became a TA.
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.main, actor.studentRemoved])
  await db.query("UPDATE public.enrollments SET course_role = 'ta' WHERE course_id = $1::bigint AND user_id = $2::uuid", [course.own, actor.studentNowTa])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

// Actively rostered students by email: the removed student is left out, the
// student who became a TA stays, and gina has not submitted.
const rosterMain = [
  [actor.studentA, email.studentA, submission.a],
  [actor.studentB, email.studentB, submission.b],
  [actor.studentC, email.studentC, submission.c],
  [actor.studentD, email.studentD, submission.d],
  [actor.studentNowTa, email.studentNowTa, submission.nowTa],
  [actor.studentNoWork, email.studentNoWork, null],
]
const COUNTS = { rostered: 6, submitted: 5, needs_attention: 1, invited: 2 }

describe('submission read functions: privileges', () => {
  it('are executable by service_role only', async () => {
    for (const signature of [
      'public.viva_class_submissions_list(uuid, bigint, integer, text, uuid)',
      'public.viva_submission_read(uuid, bigint)',
      'public.viva_submission_fields(public.submissions)',
      'public.viva_submission_student(public.users)',
      'public.viva_submission_summary(public.submissions, public.users)',
      'public.viva_submission_staff_access(uuid, bigint, bigint)',
    ]) {
      const { rows } = await db.query(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`,
        [signature],
      )
      assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true }, signature)
    }
  })

  it('leaves one class list function after rerunning the section', async () => {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'viva_class_submissions_list'")
    assert.equal(rows[0].n, 1)
  })
})

describe('viva_class_submissions_list (GET /ClassSubmissions)', () => {
  it('lists every actively rostered student with their active submission or null, and whole-exam counts', async () => {
    const result = await listClass()
    assert.equal(result.exam_id, exam.main)
    assert.equal(result.next_after, null)
    assert.deepEqual(result.counts, COUNTS)
    assert.deepEqual(result.students.map(r => [r.student.student_id, r.student.email, r.submission?.submission_id ?? null]), rosterMain)
    assert.deepEqual(result.students[0], {
      student: { student_id: actor.studentA, email: email.studentA, full_name: 'Fixture studentA' },
      submission: {
        submission_id: submission.a, status: 'ready_for_grading', error_message: null,
        uploaded_at: '2026-10-21T09:30:00.000000Z', duration_ms: null, has_report: true,
      },
    })
    assert.equal(result.students[1].student.full_name, null)
    assert.equal(result.students[2].submission.error_message, 'Transcription failed')
    assert.equal(result.students[3].submission.duration_ms, 61000)
    assert.equal(result.students[5].submission, null)
    const text = JSON.stringify(result)
    for (const hidden of ['synthetic/', 'final_comment', 'Synthetic final comment', submission.aOld, email.studentRemoved, 'pending.one', 'cancelled@']) {
      assert.ok(!text.includes(hidden), `class list must not include ${hidden}`)
    }
  })

  it('allows every instructor of the course and an exam-grader TA', async () => {
    for (const caller of [actor.instructor, actor.coInstructor, actor.taGrader]) {
      const result = await listClass(exam.main, caller)
      assert.equal(result.students.length, rosterMain.length)
      assert.deepEqual(result.counts, COUNTS)
    }
  })

  it('returns an empty list and zero counts for an exam without a roster', async () => {
    assert.deepEqual(await listClass(exam.empty), {
      exam_id: exam.empty, counts: { rostered: 0, submitted: 0, needs_attention: 0, invited: 0 }, students: [], next_after: null,
    })
  })

  it('pages through every student once, in order, with the same counts on each page', async () => {
    const seen = []
    let after = null
    let pages = 0
    do {
      const page = await listClass(exam.main, actor.taGrader, 4, after)
      pages += 1
      assert.ok(page.students.length <= 4)
      assert.deepEqual(page.counts, COUNTS)
      seen.push(page.students.map(r => r.student.student_id))
      after = page.next_after
      if (after) assert.deepEqual(after, { email: page.students.at(-1).student.email, student_id: page.students.at(-1).student.student_id })
    } while (after)
    assert.equal(pages, 2)
    assert.deepEqual(seen.flat(), rosterMain.map(([id]) => id))
  })

  it('has no next page when the last page is exactly full', async () => {
    const page = await listClass(exam.main, actor.instructor, 6)
    assert.equal(page.students.length, 6)
    assert.equal(page.next_after, null)
  })

  it('does not repeat a student when someone is rostered before the cursor while paging', async () => {
    const first = await listClass(exam.main, actor.instructor, 2)
    assert.deepEqual(first.next_after, { email: email.studentB, student_id: actor.studentB })
    // Fixture setup runs as the owner (service_role cannot write auth.users).
    const late = uid(30)
    await db.exec('RESET ROLE')
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1::uuid, 'aa-late@vt.edu')", [late])
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [exam.main, late])
    await db.exec('SET LOCAL ROLE service_role')
    const rest = await listClass(exam.main, actor.instructor, 100, first.next_after)
    assert.deepEqual(rest.students.map(r => r.student.student_id), rosterMain.slice(2).map(([id]) => id))
    assert.equal(rest.counts.rostered, 7)
  })

  it('counts and lists a student once they are re-added, and drops them when removed', async () => {
    await db.query("UPDATE public.exam_assignments SET status = 'active' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.main, actor.studentRemoved])
    let result = await listClass()
    assert.equal(result.counts.rostered, 7)
    assert.equal(result.counts.submitted, 6)
    assert.ok(result.students.some(r => r.submission?.submission_id === submission.removed))
    await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.main, actor.studentB])
    result = await listClass()
    assert.equal(result.counts.rostered, 6)
    assert.ok(!result.students.some(r => r.student.student_id === actor.studentB))
  })

  it('rejects an invalid exam ID, limit or cursor with 422', async () => {
    await expectSqlState('PT422', () => listClass('0'), 'A positive exam ID is required')
    for (const limit of [0, 101, -1]) {
      await expectSqlState('PT422', () => listClass(exam.main, actor.instructor, limit), 'Limit must be between 1 and 100')
    }
    await expectSqlState('PT422', () => jsonRpc('public.viva_class_submissions_list($1::uuid, $2::bigint, NULL::integer)', [actor.instructor, exam.main]), 'Limit must be between 1 and 100')
    for (const after of [{ email: email.studentA }, { student_id: actor.studentA }]) {
      await expectSqlState('PT422', () => listClass(exam.main, actor.instructor, 10, after), 'Invalid page cursor')
    }
  })

  it('returns 404 for a missing exam, whoever asks', async () => {
    for (const caller of [actor.instructor, actor.taOther, actor.studentA, actor.foreignInstructor]) {
      await expectSqlState('PT404', () => listClass(exam.missing, caller), 'Exam not found')
    }
  })

  it('returns 401 for an inactive or missing account', async () => {
    for (const caller of [actor.inactive, actor.missing]) {
      await expectSqlState('PT401', () => listClass(exam.main, caller), 'Account is inactive or missing')
    }
  })

  it('denies students, other TAs, demoted TAs, other courses and unenrolled admins with 403', async () => {
    for (const caller of [actor.studentA, actor.studentNowTa, actor.taOther, actor.taDemoted, actor.foreignInstructor, actor.adminOutside]) {
      await expectSqlState('PT403', () => listClass(exam.main, caller), 'Submission access is not permitted')
    }
    // A grader TA of one exam cannot list another exam in the same course.
    await expectSqlState('PT403', () => listClass(exam.ungraded, actor.taGrader), 'Submission access is not permitted')
  })

  it('takes effect at once when a TA is removed from exam_graders', async () => {
    await db.query('DELETE FROM public.exam_graders WHERE exam_id = $1::bigint AND grader_id = $2::uuid', [exam.main, actor.taGrader])
    await expectSqlState('PT403', () => listClass(exam.main, actor.taGrader))
  })
})

describe('viva_submission_read (GET /IndividualSubmission)', () => {
  it('returns the row fields, exam, active flag and storage keys, without grades', async () => {
    const result = await readOne(submission.d)
    assert.deepEqual(result, {
      submission_id: submission.d,
      exam_id: exam.main,
      student: { student_id: actor.studentD, email: email.studentD, full_name: 'Fixture studentD' },
      status: 'graded',
      error_message: null,
      uploaded_at: '2026-10-20T14:00:00.000000Z',
      duration_ms: 61000,
      has_report: true,
      is_active: true,
      storage: { video_key: `synthetic/videos/${submission.d}.webm`, report_key: `synthetic/reports/${submission.d}.pdf` },
    })
    assert.ok(!JSON.stringify(result).includes('final comment'))
  })

  it('reads an earlier, inactive attempt with its error', async () => {
    const result = await readOne(submission.aOld, actor.studentA)
    assert.equal(result.is_active, false)
    assert.equal(result.status, 'error')
    assert.equal(result.error_message, 'Transcription failed')
    assert.deepEqual(result.storage, { video_key: `synthetic/videos/${submission.aOld}.webm`, report_key: null })
  })

  it('allows course instructors, an exam-grader TA and the rostered owner', async () => {
    for (const caller of [actor.instructor, actor.coInstructor, actor.taGrader, actor.studentB]) {
      assert.equal((await readOne(submission.b, caller)).submission_id, submission.b)
    }
  })

  it('lets staff read the earlier work of a student who became a TA', async () => {
    assert.equal((await readOne(submission.nowTa, actor.instructor)).submission_id, submission.nowTa)
    assert.equal((await readOne(submission.nowTa, actor.taGrader)).submission_id, submission.nowTa)
  })

  it('lets the owner read their earlier, inactive attempt', async () => {
    assert.equal((await readOne(submission.aOld, actor.studentA)).is_active, false)
  })

  it('rejects a non-positive ID with 422', async () => {
    await expectSqlState('PT422', () => readOne('0'), 'A positive submission ID is required')
  })

  it('returns 404 for a missing submission, whoever asks', async () => {
    for (const caller of [actor.instructor, actor.studentA, actor.taOther]) {
      await expectSqlState('PT404', () => readOne(submission.missing, caller), 'Submission not found')
    }
  })

  it('returns 401 for an inactive or missing account', async () => {
    for (const caller of [actor.inactive, actor.missing]) {
      await expectSqlState('PT401', () => readOne(submission.b, caller), 'Account is inactive or missing')
    }
  })

  it('denies every negative case in the contract with 403', async () => {
    const cases = [
      [submission.b, actor.studentA, 'another student'],
      [submission.removed, actor.studentRemoved, 'removed student (owner)'],
      [submission.removed, actor.instructor, 'instructor opening a removed student\'s work'],
      [submission.removed, actor.taGrader, 'grader TA opening a removed student\'s work'],
      [submission.nowTa, actor.studentNowTa, 'owner whose course role is now ta'],
      [submission.b, actor.taOther, 'TA of the course not in exam_graders'],
      [submission.b, actor.taDemoted, 'TA in exam_graders whose course role was removed'],
      [submission.ungraded, actor.taGrader, 'grader TA of a different exam'],
      [submission.b, actor.foreignInstructor, 'instructor of another course'],
      [submission.b, actor.adminOutside, 'admin not enrolled'],
    ]
    for (const [id, caller, label] of cases) {
      await expectSqlState('PT403', () => readOne(id, caller), 'Submission access is not permitted').catch(error => {
        throw new Error(`${label}: ${error.message}`)
      })
    }
  })

  it('restores access for the owner and staff when the student is re-added', async () => {
    await db.query("UPDATE public.exam_assignments SET status = 'active' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [exam.main, actor.studentRemoved])
    for (const caller of [actor.studentRemoved, actor.instructor, actor.taGrader]) {
      assert.equal((await readOne(submission.removed, caller)).submission_id, submission.removed)
    }
    const listed = (await listClass()).students.map(r => r.submission?.submission_id)
    assert.ok(listed.includes(submission.removed))
  })
})
