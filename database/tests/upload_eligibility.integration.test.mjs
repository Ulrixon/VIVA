/**
 * Upload eligibility RPC (task 9.3) in real PostgreSQL/WASM.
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
const actor = { instructor: uid(1), ta: uid(2), student: uid(3), removed: uid(4), inactive: uid(5), missing: uid(99) }
const course = '9007199254740993'
const exam = { open: '9223372036854775700', missing: '9223372036854775702' }

async function eligibility(caller = actor.student, examId = exam.open) {
  const { rows } = await db.query('SELECT public.viva_upload_eligibility($1::uuid, $2::bigint) AS result', [caller, examId])
  return rows[0].result
}

async function setExam(fields) {
  for (const [column, value] of Object.entries(fields)) {
    await db.query(`UPDATE public.exams SET ${column} = ${value} WHERE id = $1::bigint`, [exam.open])
  }
}

async function expectSqlState(code, call) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(call, error => {
      assert.equal(error.code, code, error.message)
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
  for (const [name, role] of [['instructor', 'instructor'], ['ta', 'ta'], ['student', 'student'], ['removed', 'student'], ['inactive', 'student']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course, actor[name], role])
  }
  await db.query(
    `INSERT INTO public.exams (id, course_id, title, is_published, due_at, created_by) OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, now() + interval '1 day', $3::uuid)`,
    [exam.open, course, actor.instructor],
  )
  await db.query(
    `INSERT INTO public.exam_assignments (exam_id, student_id, status)
     VALUES ($1::bigint, $2::uuid, 'active'), ($1::bigint, $3::uuid, 'active'), ($1::bigint, $4::uuid, 'removed')`,
    [exam.open, actor.student, actor.ta, actor.removed],
  )
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('upload eligibility', () => {
  it('reports an open, published exam for a rostered student', async () => {
    assert.deepEqual(await eligibility(), {
      exam_found: true, course_student: true, rostered: true, published: true,
      closed: false, has_submission: false, allow_multiple_attempts: true,
    })
  })

  it('returns only exam_found for a missing exam', async () => {
    assert.deepEqual(await eligibility(actor.student, exam.missing), { exam_found: false })
  })

  it('does not treat a rostered TA as a course student', async () => {
    const r = await eligibility(actor.ta)
    assert.equal(r.course_student, false)
    assert.equal(r.rostered, true)
  })

  it('does not count a removed roster row', async () => {
    assert.equal((await eligibility(actor.removed)).rostered, false)
  })

  it('reports an unpublished exam', async () => {
    await setExam({ is_published: 'false' })
    assert.equal((await eligibility()).published, false)
  })

  it('treats a deadline equal to now as closed, and no deadline as open', async () => {
    await setExam({ due_at: 'now()' })
    assert.equal((await eligibility()).closed, true)
    await setExam({ due_at: 'NULL' })
    assert.equal((await eligibility()).closed, false)
  })

  it('counts an inactive earlier submission and reports single-attempt exams', async () => {
    await setExam({ allow_multiple_attempts: 'false' })
    await db.query(
      `INSERT INTO public.submissions (exam_id, student_id, video_r2_key, is_active)
       VALUES ($1::bigint, $2::uuid, 'uploads/synthetic.webm', false)`,
      [exam.open, actor.student],
    )
    const r = await eligibility()
    assert.equal(r.has_submission, true)
    assert.equal(r.allow_multiple_attempts, false)
  })

  it('rejects inactive and missing accounts', async () => {
    await expectSqlState('PT401', () => eligibility(actor.inactive))
    await expectSqlState('PT401', () => eligibility(actor.missing))
  })

  it('is INVOKER with an empty search_path and callable by service_role only', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_upload_eligibility(uuid,bigint)'::regprocedure`)
    const p = rows[0]
    assert.equal(p.prosecdef, false)
    assert.ok(p.proconfig.includes('search_path=""'))
    assert.deepEqual([p.service_execute, p.anon_execute, p.authenticated_execute], [true, false, false])
  })
})
