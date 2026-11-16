/**
 * Student exam read RPC (GET /StudentExam, schema section 26) in real PostgreSQL/WASM.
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
const exam = { open: '9223372036854775700', missing: '9223372036854775702', hidden: '9223372036854775703' }
async function read(caller = actor.student, examId = exam.open) {
  const { rows } = await db.query('SELECT public.viva_student_exam_read($1::uuid, $2::bigint) AS result', [caller, examId])
  return rows[0].result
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
  await db.query(
    `INSERT INTO public.questions (exam_id, question_number, prompt, sample_answer)
     VALUES ($1::bigint, 2, 'Synthetic question two', 'SECRET sample two'),
            ($1::bigint, 1, 'Synthetic question one', 'SECRET sample one')`,
    [exam.open],
  )
  await db.query(
    `UPDATE public.exams SET instructions = 'Synthetic instructions' WHERE id = $1::bigint`, [exam.open])
  await db.query(
    `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, $2::bigint, 'Synthetic unrostered exam', true, $3::uuid)`,
    [exam.hidden, course, actor.instructor],
  )
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('student exam read', () => {
  it('returns the instructions and ordered prompts, without sample answers', async () => {
    const r = await read()
    assert.deepEqual(Object.keys(r).sort(), ['course_id', 'due_at', 'exam_id', 'instructions', 'questions', 'title'])
    assert.equal(r.exam_id, exam.open)
    assert.equal(r.course_id, course)
    assert.equal(r.instructions, 'Synthetic instructions')
    assert.match(r.due_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
    assert.deepEqual(r.questions.map(q => [q.question_number, q.prompt]), [[1, 'Synthetic question one'], [2, 'Synthetic question two']])
    assert.deepEqual(Object.keys(r.questions[0]).sort(), ['prompt', 'question_id', 'question_number'])
    assert.ok(!JSON.stringify(r).includes('SECRET'))
  })

  it('stays readable after the deadline, with an empty question list and null due date when unset', async () => {
    await setExam({ due_at: "now() - interval '1 day'" })
    assert.equal((await read()).exam_id, exam.open)
    await db.query('DELETE FROM public.questions WHERE exam_id = $1::bigint', [exam.open])
    await setExam({ due_at: 'NULL', instructions: 'NULL' })
    const r = await read()
    assert.deepEqual([r.questions, r.due_at, r.instructions], [[], null, null])
  })

  it('hides exams the caller may not take behind the same not-found answer', async () => {
    await expectSqlError('PT404', 'Exam not found', () => read(actor.student, exam.missing))
    await expectSqlError('PT404', 'Exam not found', () => read(actor.student, exam.hidden))
    await expectSqlError('PT404', 'Exam not found', () => read(actor.ta))
    await expectSqlError('PT404', 'Exam not found', () => read(actor.removed))
    await expectSqlError('PT404', 'Exam not found', () => read(actor.instructor))
    await setExam({ is_published: 'false' })
    await expectSqlError('PT404', 'Exam not found', () => read())
  })

  it('refuses inactive or missing accounts and invalid IDs', async () => {
    await expectSqlError('PT401', 'Account is inactive or missing', () => read(actor.inactive))
    await expectSqlError('PT401', 'Account is inactive or missing', () => read(actor.missing))
    await expectSqlError('PT422', 'A positive exam ID is required', () => read(actor.student, '0'))
  })

  it('is INVOKER with an empty search_path and callable by service_role only', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_student_exam_read(uuid,bigint)'::regprocedure`)
    const p = rows[0]
    assert.equal(p.prosecdef, false)
    assert.ok(p.proconfig.includes('search_path=""'))
    assert.deepEqual([p.service_execute, p.anon_execute, p.authenticated_execute], [true, false, false])
  })
})
