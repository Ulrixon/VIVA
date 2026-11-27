/**
 * Upload completion RPC (task 9.4) in real PostgreSQL/WASM.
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
  instructor: uid(1), ta: uid(2), student: uid(3), removed: uid(4), inactive: uid(5), other: uid(6), missing: uid(99),
}
const course = '9007199254740993'
const exam = { open: '9223372036854775700', missing: '9223372036854775702' }
const key = (who = actor.student, n = 1) => `uploads/${exam.open}/${who}/${n}.webm`

async function complete(caller = actor.student, examId = exam.open, objectKey = key()) {
  const { rows } = await db.query(
    'SELECT public.viva_upload_complete($1::uuid, $2::bigint, $3::text) AS result', [caller, examId, objectKey])
  return rows[0].result
}

async function submissions(who = actor.student) {
  const { rows } = await db.query(
    'SELECT video_r2_key, is_active FROM public.submissions WHERE student_id = $1::uuid ORDER BY id', [who])
  return rows
}

async function setExam(fields) {
  for (const [column, value] of Object.entries(fields)) {
    await db.query(`UPDATE public.exams SET ${column} = ${value} WHERE id = $1::bigint`, [exam.open])
  }
}

async function expectSqlError(code, message, call) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(call, error => {
      assert.equal(error.code, code, error.message)
      assert.equal(error.message, message)
      return true
    })
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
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
  await db.exec(await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8'))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name}@vt.edu`])
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = $1::uuid", [actor.instructor])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $2::uuid)`,
    [course, actor.instructor],
  )
  const roles = [['instructor', 'instructor'], ['ta', 'ta'], ['student', 'student'], ['removed', 'student'],
    ['inactive', 'student'], ['other', 'student']]
  for (const [name, role] of roles) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course, actor[name], role])
  }
  await db.query(
    `INSERT INTO public.exams (id, course_id, title, is_published, due_at, created_by) OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, now() + interval '1 day', $3::uuid)`,
    [exam.open, course, actor.instructor],
  )
  await db.query(
    `INSERT INTO public.exam_assignments (exam_id, student_id, status)
     VALUES ($1::bigint, $2::uuid, 'active'), ($1::bigint, $3::uuid, 'active'),
            ($1::bigint, $4::uuid, 'removed'), ($1::bigint, $5::uuid, 'active')`,
    [exam.open, actor.student, actor.ta, actor.removed, actor.other],
  )
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('upload completion', () => {
  it('creates the active submission for a verified video', async () => {
    const r = await complete()
    assert.equal(r.replay, false)
    assert.ok(Number.isInteger(r.submission_id) && r.submission_id > 0)
    assert.ok(!Number.isNaN(Date.parse(r.uploaded_at)))
    assert.deepEqual(await submissions(), [{ video_r2_key: key(), is_active: true }])
  })

  it('returns the stored result when the same upload completes again', async () => {
    const first = await complete()
    const again = await complete()
    assert.deepEqual(again, { ...first, replay: true })
    assert.equal((await submissions()).length, 1)
  })

  it('replays after the deadline, but refuses a new upload after it', async () => {
    const first = await complete()
    await setExam({ due_at: 'now()' })
    assert.equal((await complete()).submission_id, first.submission_id)
    await expectSqlError('PT403', 'exam_closed', () => complete(actor.student, exam.open, key(actor.student, 2)))
  })

  it('makes a newer video active and keeps the older one inactive', async () => {
    await complete()
    await complete(actor.student, exam.open, key(actor.student, 2))
    assert.deepEqual(await submissions(), [
      { video_r2_key: key(), is_active: false },
      { video_r2_key: key(actor.student, 2), is_active: true },
    ])
  })

  it('refuses a second video on a single-attempt exam', async () => {
    await setExam({ allow_multiple_attempts: 'false' })
    await complete()
    await expectSqlError('PT409', 'resubmission_not_allowed', () => complete(actor.student, exam.open, key(actor.student, 2)))
  })

  it('refuses a new video after the exam grades are approved, but still replays', async () => {
    await complete()
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    assert.equal((await complete()).replay, true)
    await expectSqlError('PT409', 'grades_locked', () => complete(actor.student, exam.open, key(actor.student, 2)))
    assert.deepEqual((await submissions()).map(s => s.is_active), [true])
  })

  it('refuses a key that belongs to another student', async () => {
    await complete(actor.other, exam.open, key(actor.other))
    await expectSqlError('PT403', 'not_owner', () => complete(actor.student, exam.open, key(actor.other)))
  })

  it('refuses unpublished exams, missing exams, TAs, removed students and inactive accounts', async () => {
    await expectSqlError('PT404', 'exam_not_found', () => complete(actor.student, exam.missing))
    await expectSqlError('PT403', 'not_course_student', () => complete(actor.ta, exam.open, key(actor.ta)))
    await expectSqlError('PT403', 'not_rostered', () => complete(actor.removed, exam.open, key(actor.removed)))
    await expectSqlError('PT401', 'Account is inactive or missing', () => complete(actor.inactive))
    await expectSqlError('PT401', 'Account is inactive or missing', () => complete(actor.missing))
    await setExam({ is_published: 'false' })
    await expectSqlError('PT403', 'exam_not_published', () => complete())
    assert.deepEqual(await submissions(), [])
  })

  it('is INVOKER with an empty search_path and callable by service_role only', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_upload_complete(uuid,bigint,text)'::regprocedure`)
    const p = rows[0]
    assert.equal(p.prosecdef, false)
    assert.ok(p.proconfig.includes('search_path=""'))
    assert.deepEqual([p.service_execute, p.anon_execute, p.authenticated_execute], [true, false, false])
  })
})

const reportKey = (who = actor.student, n = 1) => `uploads/${exam.open}/${who}/${n}.pdf`

async function attach(caller = actor.student, examId = exam.open, objectKey = reportKey()) {
  const { rows } = await db.query(
    'SELECT public.viva_report_attach($1::uuid, $2::bigint, $3::text) AS result', [caller, examId, objectKey])
  return rows[0].result
}

async function reports(who = actor.student) {
  const { rows } = await db.query(
    `SELECT video_r2_key, report_r2_key, report_uploaded_at IS NOT NULL AS has_time, is_active
     FROM public.submissions WHERE student_id = $1::uuid ORDER BY id`, [who])
  return rows
}

describe('report attachment', () => {
  it('links a verified report to the active submission without changing its status', async () => {
    const video = await complete()
    const r = await attach()
    assert.equal(r.replay, false)
    assert.equal(r.submission_id, video.submission_id)
    assert.ok(!Number.isNaN(Date.parse(r.attached_at)))
    assert.deepEqual(await reports(), [{ video_r2_key: key(), report_r2_key: reportKey(), has_time: true, is_active: true }])
    const { rows } = await db.query('SELECT status FROM public.submissions WHERE id = $1::bigint', [video.submission_id])
    assert.equal(rows[0].status, 'uploaded')
  })

  it('returns the stored result when the same report completes again, even after the deadline', async () => {
    await complete()
    const first = await attach()
    await setExam({ due_at: 'now()' })
    assert.deepEqual(await attach(), { ...first, replay: true })
    await expectSqlError('PT403', 'exam_closed', () => attach(actor.student, exam.open, reportKey(actor.student, 2)))
  })

  it('replaces an older report with a newer one', async () => {
    await complete()
    await attach()
    await attach(actor.student, exam.open, reportKey(actor.student, 2))
    assert.equal((await reports())[0].report_r2_key, reportKey(actor.student, 2))
  })

  it('needs a video first, and a newer video starts without a report', async () => {
    await expectSqlError('PT409', 'submission_required', () => attach())
    await complete()
    await attach()
    await complete(actor.student, exam.open, key(actor.student, 2))
    assert.deepEqual((await reports()).map(r => [r.report_r2_key, r.is_active]), [[reportKey(), false], [null, true]])
    await attach(actor.student, exam.open, reportKey(actor.student, 2))
    assert.equal((await reports())[1].report_r2_key, reportKey(actor.student, 2))
  })

  it('refuses a report after the exam grades are approved', async () => {
    await complete()
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    await expectSqlError('PT409', 'grades_locked', () => attach())
  })

  it('refuses a key that belongs to another student', async () => {
    await complete(actor.other, exam.open, key(actor.other))
    await attach(actor.other, exam.open, reportKey(actor.other))
    await complete()
    await expectSqlError('PT403', 'not_owner', () => attach(actor.student, exam.open, reportKey(actor.other)))
  })

  it('refuses unpublished exams, missing exams, TAs, removed students and inactive accounts', async () => {
    await complete()
    await expectSqlError('PT404', 'exam_not_found', () => attach(actor.student, exam.missing))
    await expectSqlError('PT403', 'not_course_student', () => attach(actor.ta, exam.open, reportKey(actor.ta)))
    await expectSqlError('PT403', 'not_rostered', () => attach(actor.removed, exam.open, reportKey(actor.removed)))
    await expectSqlError('PT401', 'Account is inactive or missing', () => attach(actor.inactive))
    await expectSqlError('PT401', 'Account is inactive or missing', () => attach(actor.missing))
    await setExam({ is_published: 'false' })
    await expectSqlError('PT403', 'exam_not_published', () => attach())
    assert.equal((await reports())[0].report_r2_key, null)
  })

  it('is INVOKER with an empty search_path and callable by service_role only', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_report_attach(uuid,bigint,text)'::regprocedure`)
    const p = rows[0]
    assert.equal(p.prosecdef, false)
    assert.ok(p.proconfig.includes('search_path=""'))
    assert.deepEqual([p.service_execute, p.anon_execute, p.authenticated_execute], [true, false, false])
  })
})
