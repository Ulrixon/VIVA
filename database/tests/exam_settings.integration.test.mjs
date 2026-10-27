/**
 * Runs the original schema and exam-settings migration in real PostgreSQL/WASM.
 * From database/, run npm ci followed by npm test with Node >=22.22.3.
 * VIVA_PGLITE_MODULE may optionally select an absolute temporary module path.
 * All identities and records below are synthetic; no hosted service is called.
 * PGlite uses one connection, so these tests do not prove concurrent lock timing.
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
  adminEnrolled: uid(3),
  adminOutside: uid(4),
  taAssigned: uid(5),
  taUnassigned: uid(6),
  student: uid(7),
  studentUnrostered: uid(8),
  studentRemoved: uid(9),
  inactive: uid(10),
  foreignInstructor: uid(11),
  taRostered: uid(12),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994', missing: '9007199254740995' }
const exam = {
  draft: '9223372036854775700',
  published: '9223372036854775701',
  hidden: '9223372036854775702',
  foreign: '9223372036854775703',
  missing: '9223372036854775704',
}

async function jsonRpc(sql, values) {
  const { rows } = await db.query(`SELECT ${sql} AS result`, values)
  return rows[0].result
}

function readSettings(examId = exam.draft, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_settings_read($1::bigint, $2::uuid)', [examId, caller])
}

function listGraders(examId = exam.draft, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_graders_list($1::bigint, $2::uuid)', [examId, caller])
}

function readVisible(examId = exam.draft, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_read_visible($1::bigint, $2::uuid)', [examId, caller])
}

function listVisible(caller = actor.instructor, courseId = course.own) {
  return jsonRpc('public.viva_exam_list_visible($1::uuid, $2::bigint)', [caller, courseId])
}

function listStudentExams(caller = actor.student) {
  return jsonRpc('public.viva_student_exams_list($1::uuid)', [caller])
}

function createExam(body, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_create($1::uuid, $2::jsonb)', [caller, JSON.stringify(body)])
}

function readContent(examId, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_read_content($1::uuid, $2::bigint)', [caller, examId])
}

function updateExam(examId, expected, changes, caller = actor.instructor) {
  return jsonRpc('public.viva_exam_update($1::uuid, $2::bigint, $3::timestamptz, $4::jsonb)',
    [caller, examId, expected, JSON.stringify(changes)])
}

function saveSettings({
  examId = exam.draft,
  caller = actor.instructor,
  dueAt = '2026-10-20T13:00:00-04:00',
  published = true,
  graders = [actor.taAssigned, actor.coInstructor],
  expected,
} = {}) {
  return jsonRpc(
    'public.viva_exam_settings_save($1::bigint, $2::uuid, $3::timestamptz, $4::boolean, $5::uuid[], $6::timestamptz)',
    [examId, caller, dueAt, published, graders, expected],
  )
}

async function expectSqlState(code, call, message) {
  // A failed PostgreSQL statement aborts its transaction; recover before the
  // next assertion so failures can also prove that the database stayed intact.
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

async function rawExamState() {
  const { rows } = await db.query(
    `SELECT id::text, course_id::text, title, instructions, due_at::text,
            is_published, allow_multiple_attempts, created_by::text, updated_at::text,
            COALESCE((SELECT array_agg(grader_id::text ORDER BY grader_id)
                      FROM public.exam_graders WHERE exam_id = e.id), ARRAY[]::text[]) AS graders
       FROM public.exams e WHERE id = $1::bigint`,
    [exam.draft],
  )
  return rows[0]
}

function assertUtcIso(value) {
  assert.equal(typeof value, 'string')
  assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/)
  assert.ok(Number.isFinite(Date.parse(value)))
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
  // Databases built from an earlier schema apply sections 12 and 13 on their
  // own, so rerunning them must remain safe before fixtures are added.
  const section12 = schema.indexOf('-- 12. SERVER-ONLY EXAM FUNCTIONS')
  assert.ok(section12 > 0)
  await db.exec(schema.slice(section12))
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
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = $1::uuid", [actor.instructor])
  await db.query("UPDATE public.users SET role = 'admin' WHERE id = ANY($1::uuid[])", [[actor.adminEnrolled, actor.adminOutside]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query('UPDATE public.users SET full_name = NULL WHERE id = $1::uuid', [actor.coInstructor])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.instructor],
  )
  for (const [name, role] of [
    ['instructor', 'instructor'], ['coInstructor', 'instructor'], ['adminEnrolled', 'instructor'],
    ['taAssigned', 'ta'], ['taUnassigned', 'ta'], ['taRostered', 'ta'],
    ['student', 'student'], ['studentUnrostered', 'student'], ['studentRemoved', 'student'],
    ['inactive', 'ta'],
  ]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  for (const [name, id] of Object.entries(exam)) {
    if (name === 'missing') continue
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, instructions, due_at, is_published, created_by, updated_at)
       OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3, $4, $5::timestamptz, $6, $7::uuid, $8::timestamptz)`,
      [id, name === 'foreign' ? course.foreign : course.own, `Synthetic ${name}`, 'Synthetic instructions',
        '2026-10-18T09:00:00-04:00', name === 'published', actor.instructor, '2026-10-12T15:30:00.000001Z'],
    )
  }
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid), ($1::bigint, $3::uuid)', [exam.draft, actor.taAssigned, actor.instructor])
  for (const id of [exam.draft, exam.published, exam.hidden]) {
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [id, actor.student, 'active'])
  }
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [exam.published, actor.studentRemoved, 'removed'])
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [exam.published, actor.taRostered, 'active'])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })
// PGlite's WASM runtime interferes with the isolated node:test subprocess event
// stream. The package script uses the official isolation=none flag to retain
// every test result, then force-exit disposes of this in-memory engine after
// tests complete. Calling db.close() here can truncate the runner's report.

describe('exam-settings RPC authorization and atomic persistence', () => {
  it('uses a non-superuser BYPASSRLS service role with explicit table grants', async () => {
    const { rows } = await db.query(`
      SELECT current_user AS caller, version() AS engine, r.rolbypassrls, r.rolsuper,
             has_schema_privilege(current_user, 'public', 'USAGE') AS schema_usage,
             has_table_privilege(current_user, 'public.exams', 'SELECT') AS exam_read,
             has_table_privilege(current_user, 'public.exams', 'UPDATE') AS exam_update,
             has_table_privilege(current_user, 'public.exam_graders', 'INSERT') AS grader_insert,
             has_table_privilege(current_user, 'public.exam_graders', 'DELETE') AS grader_delete,
             has_sequence_privilege(current_user, 'public.exams_id_seq', 'USAGE') AS sequence_usage
      FROM pg_roles r WHERE r.rolname = current_user
    `)
    const identity = rows[0]
    assert.equal(identity.caller, 'service_role')
    assert.equal(identity.rolbypassrls, true)
    assert.equal(identity.rolsuper, false)
    for (const name of ['schema_usage', 'exam_read', 'exam_update', 'grader_insert', 'grader_delete', 'sequence_usage']) assert.equal(identity[name], true)
    assert.match(identity.engine, /^PostgreSQL \d+/)
    console.log(`SQL integration engine: ${identity.engine}`)
  })

  it('retains the shared exam-row lock protecting a coherent settings read', async () => {
    const { rows } = await db.query("SELECT pg_get_functiondef('public.viva_exam_settings_read(bigint, uuid)'::regprocedure) AS definition")
    assert.match(rows[0].definition, /FOR\s+SHARE/i)
  })

  it('keeps every RPC SECURITY INVOKER with an empty search path and scoped EXECUTE grants', async () => {
    for (const signature of [
      'public.viva_exam_settings_read(bigint,uuid)',
      'public.viva_exam_settings_save(bigint,uuid,timestamptz,boolean,uuid[],timestamptz)',
      'public.viva_exam_graders_list(bigint,uuid)',
      'public.viva_exam_read_visible(bigint,uuid)',
      'public.viva_exam_list_visible(uuid,bigint)',
    ]) {
      const { rows } = await db.query(`
        SELECT p.prosecdef, p.proconfig,
               has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
               has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
               has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
        FROM pg_proc p WHERE p.oid = $1::regprocedure
      `, [signature])
      assert.equal(rows.length, 1, signature)
      const privileges = rows[0]
      assert.equal(privileges.prosecdef, false, signature)
      assert.ok(privileges.proconfig.includes('search_path=""'), signature)
      assert.equal(privileges.service_execute, true, signature)
      assert.equal(privileges.anon_execute, false, signature)
      assert.equal(privileges.authenticated_execute, false, signature)
    }
  })

  it('reads lossless BIGINT strings, UTC timestamps and sorted grader UUIDs', async () => {
    const settings = await readSettings()
    assert.deepEqual(Object.keys(settings).sort(), ['course_id', 'due_at', 'exam_id', 'grader_ids', 'is_published', 'updated_at'])
    assert.equal(settings.exam_id, exam.draft)
    assert.equal(settings.course_id, course.own)
    assert.equal(settings.is_published, false)
    assert.deepEqual(settings.grader_ids, [actor.instructor, actor.taAssigned].sort())
    assertUtcIso(settings.due_at)
    assertUtcIso(settings.updated_at)
    assert.equal(Date.parse(settings.due_at), Date.parse('2026-10-18T13:00:00Z'))
  })

  it('allows any course instructor independent of exam creator or account role', async () => {
    for (const caller of [actor.coInstructor, actor.adminEnrolled]) {
      const before = await readSettings(exam.draft, caller)
      const saved = await saveSettings({ caller, expected: before.updated_at })
      assert.equal(saved.exam_id, exam.draft)
    }
    const { rows } = await db.query('SELECT created_by::text FROM public.exams WHERE id = $1::bigint', [exam.draft])
    assert.equal(rows[0].created_by, actor.instructor)
  })

  it('rejects absent/inactive profiles with PT401 before resource checks', async () => {
    for (const caller of [actor.inactive, actor.missing, null]) {
      await expectSqlState('PT401', () => readSettings(exam.missing, caller))
      await expectSqlState('PT401', () => listVisible(caller, course.missing))
    }
  })

  it('distinguishes absent resources from forbidden course access', async () => {
    await expectSqlState('PT404', () => readSettings(exam.missing))
    await expectSqlState('PT404', () => readVisible(exam.missing))
    await expectSqlState('PT404', () => listVisible(actor.instructor, course.missing))
    for (const caller of [actor.adminOutside, actor.foreignInstructor, actor.student, actor.taAssigned]) {
      await expectSqlState('PT403', () => readSettings(exam.draft, caller))
      await expectSqlState('PT403', () => listGraders(exam.draft, caller))
      await expectSqlState('PT403', () => saveSettings({ caller, expected: '2026-10-12T15:30:00.000001Z' }))
    }
    await expectSqlState('PT403', () => readVisible(exam.foreign))
    await expectSqlState('PT403', () => listVisible(actor.adminOutside))
    await expectSqlState('PT422', () => listVisible(actor.instructor, null))
  })

  it('lists only active same-course TAs and instructors with a label fallback', async () => {
    const choices = await listGraders()
    assert.deepEqual(choices.map(row => row.id).sort(), [actor.instructor, actor.coInstructor, actor.adminEnrolled, actor.taAssigned, actor.taUnassigned, actor.taRostered].sort())
    const coInstructor = choices.find(row => row.id === actor.coInstructor)
    assert.deepEqual(coInstructor, { id: actor.coInstructor, label: 'synthetic-coinstructor@vt.edu', course_role: 'instructor' })
    assert.deepEqual(choices.find(row => row.id === actor.taAssigned), { id: actor.taAssigned, label: 'Fixture taAssigned', course_role: 'ta' })
  })

  it('persists all settings and grader replacement together, then reloads', async () => {
    const before = await readSettings()
    const untouched = await rawExamState()
    const saved = await saveSettings({ expected: before.updated_at })
    assert.deepEqual(await readSettings(), saved)
    assert.equal(saved.is_published, true)
    assert.deepEqual(saved.grader_ids, [actor.coInstructor, actor.taAssigned].sort())
    assertUtcIso(saved.due_at)
    assert.equal(Date.parse(saved.due_at), Date.parse('2026-10-20T17:00:00Z'))
    assertUtcIso(saved.updated_at)
    const { rows } = await db.query('SELECT updated_at > $2::timestamptz AS increased FROM public.exams WHERE id = $1::bigint', [exam.draft, before.updated_at])
    assert.equal(rows[0].increased, true)
    const after = await rawExamState()
    for (const field of ['title', 'instructions', 'allow_multiple_attempts', 'created_by', 'course_id']) assert.equal(after[field], untouched[field])
  })

  it('accepts NULL due date, an empty grader list and a past deadline', async () => {
    let current = await readSettings()
    current = await saveSettings({ dueAt: null, graders: [], published: false, expected: current.updated_at })
    assert.equal(current.due_at, null)
    assert.deepEqual(current.grader_ids, [])
    current = await saveSettings({ dueAt: '2000-01-01T00:00:00Z', graders: [], expected: current.updated_at })
    assert.equal(Date.parse(current.due_at), Date.parse('2000-01-01T00:00:00Z'))
  })

  it('strictly advances updated_at even when its prior value is in the future', async () => {
    await db.query("UPDATE public.exams SET updated_at = '2100-01-01T00:00:00.000001Z' WHERE id = $1::bigint", [exam.draft])
    const before = await readSettings()
    const saved = await saveSettings({ expected: before.updated_at })
    const { rows } = await db.query('SELECT ($1::timestamptz - $2::timestamptz) >= interval \'1 microsecond\' AS advanced', [saved.updated_at, before.updated_at])
    assert.equal(rows[0].advanced, true)
  })

  it('rejects a stale optimistic version without changing settings or graders', async () => {
    const before = await readSettings()
    await saveSettings({ expected: before.updated_at })
    const snapshot = await rawExamState()
    await expectSqlState('PT409', () => saveSettings({ dueAt: null, graders: [], published: false, expected: before.updated_at }))
    assert.deepEqual(await rawExamState(), snapshot)
  })

  for (const [name, graders] of [
    ['NULL list', null], ['NULL element', [actor.taAssigned, null]],
    ['duplicate', [actor.taAssigned, actor.taAssigned]], ['unknown', [actor.missing]],
    ['inactive', [actor.inactive]], ['other-course instructor', [actor.foreignInstructor]],
    ['course student', [actor.student]], ['unenrolled admin', [actor.adminOutside]],
  ]) {
    it(`rejects ${name} grader selection and leaves every setting unchanged`, async () => {
      const before = await readSettings()
      const snapshot = await rawExamState()
      await expectSqlState('PT422', () => saveSettings({ graders, expected: before.updated_at }))
      assert.deepEqual(await rawExamState(), snapshot)
    })
  }

  it('rejects 101 selected graders with the cap error before any write', async () => {
    const before = await readSettings()
    const snapshot = await rawExamState()
    const graders = Array.from({ length: 101 }, (_, index) => uid(100 + index))
    await expectSqlState(
      'PT422',
      () => saveSettings({ graders, expected: before.updated_at }),
      'At most 100 graders may be selected',
    )
    assert.deepEqual(await rawExamState(), snapshot)
  })

  it('rolls back the exam UPDATE and grader DELETE when the later INSERT fails', async () => {
    const before = await readSettings()
    const snapshot = await rawExamState()
    await db.exec(`
      RESET ROLE;
      CREATE FUNCTION public.synthetic_fail_grader_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION USING ERRCODE = 'XX000', MESSAGE = 'Synthetic transaction failure'; END;
      $$;
      CREATE TRIGGER synthetic_fail_grader_insert BEFORE INSERT ON public.exam_graders
        FOR EACH ROW EXECUTE FUNCTION public.synthetic_fail_grader_insert();
      SET LOCAL ROLE service_role;
    `)
    await expectSqlState('XX000', () => saveSettings({ expected: before.updated_at }))
    assert.deepEqual(await rawExamState(), snapshot)
    assert.deepEqual(await readSettings(), before)
  })

  it('denies every trusted RPC to anon and authenticated roles', async () => {
    const before = await readSettings()
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET LOCAL ROLE ${role}`)
      for (const call of [
        () => readSettings(), () => listGraders(), () => readVisible(),
        () => listVisible(), () => saveSettings({ expected: before.updated_at }),
      ]) await expectSqlState('42501', call)
    }
    await db.exec('SET LOCAL ROLE service_role')
    assert.deepEqual(await readSettings(), before)
  })
})

describe('exam visibility through the trusted read RPCs', () => {
  it('shows course instructors all their exams including drafts', async () => {
    const listed = await listVisible(actor.coInstructor)
    assert.deepEqual(listed.map(row => row.exam_id).sort(), [exam.draft, exam.published, exam.hidden].sort())
    const visible = await readVisible(exam.draft, actor.coInstructor)
    assert.deepEqual(Object.keys(visible).sort(), ['course_id', 'due_at', 'exam_id', 'instructions', 'is_published', 'title'])
    assert.equal(visible.title, 'Synthetic draft')
    assert.equal(visible.instructions, 'Synthetic instructions')
    assert.equal(visible.course_id, course.own)
    assert.equal(visible.is_published, false)
  })

  it('shows a TA only assigned exams, including an assigned draft', async () => {
    assert.equal((await readVisible(exam.draft, actor.taAssigned)).exam_id, exam.draft)
    assert.deepEqual((await listVisible(actor.taAssigned)).map(row => row.exam_id), [exam.draft])
    await expectSqlState('PT403', () => readVisible(exam.published, actor.taAssigned))
    await expectSqlState('PT403', () => readVisible(exam.draft, actor.taUnassigned))
    assert.deepEqual(await listVisible(actor.taUnassigned), [])
  })

  it('shows a student only published exams on their active roster', async () => {
    const visible = await readVisible(exam.published, actor.student)
    assert.equal(visible.exam_id, exam.published)
    assert.deepEqual((await listVisible(actor.student)).map(row => row.exam_id), [exam.published])
    await expectSqlState('PT403', () => readVisible(exam.draft, actor.student))
    await expectSqlState('PT403', () => readVisible(exam.published, actor.studentUnrostered))
    await expectSqlState('PT403', () => readVisible(exam.published, actor.studentRemoved))
    assert.deepEqual(await listVisible(actor.studentUnrostered), [])
    assert.deepEqual(await listVisible(actor.studentRemoved), [])
  })

  it('requires a student course enrollment in addition to an active roster', async () => {
    await db.query('DELETE FROM public.enrollments WHERE user_id = $1::uuid AND course_id = $2::bigint', [actor.student, course.own])
    await expectSqlState('PT403', () => readVisible(exam.published, actor.student))
    await expectSqlState('PT403', () => listVisible(actor.student))
  })

  it('does not let a TA use an unrelated student roster instead of a grader assignment', async () => {
    await expectSqlState('PT403', () => readVisible(exam.published, actor.taRostered))
    assert.deepEqual(await listVisible(actor.taRostered), [])
  })

  it('reflects unpublishing in both student reads and lists immediately', async () => {
    const before = await readSettings(exam.published)
    await saveSettings({ examId: exam.published, published: false, graders: [], expected: before.updated_at })
    await expectSqlState('PT403', () => readVisible(exam.published, actor.student))
    assert.deepEqual(await listVisible(actor.student), [])
    assert.equal((await readVisible(exam.published)).is_published, false)
  })
})

describe('student exam list RPC', () => {
  const peer = uid(13)
  const secondCourse = '9007199254740996'
  const soon = '9223372036854775710'
  const noDeadline = '9223372036854775711'
  let submission

  async function addSubmission(examId, studentId, status, active) {
    const { rows } = await db.query(
      `INSERT INTO public.submissions (exam_id, student_id, video_r2_key, status, is_active)
       VALUES ($1::bigint, $2::uuid, $3, $4, $5) RETURNING id::text`,
      [examId, studentId, `synthetic/${examId}/${studentId}/${status}/${active}.mp4`, status, active],
    )
    return rows[0].id
  }

  // Extra fixtures live inside each test's transaction and roll back with it,
  // so the suites above keep their original data.
  beforeEach(async () => {
    await db.exec('RESET ROLE')
    await db.query(
      'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [peer, 'synthetic-peer@vt.edu', JSON.stringify({ full_name: 'Fixture peer' })],
    )
    await db.query(
      `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
        VALUES ($1::bigint, 'SYN3', 'Second synthetic course', 'Synthetic 2026', $2::uuid)`,
      [secondCourse, actor.instructor],
    )
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, due_at, is_published, created_by) OVERRIDING SYSTEM VALUE
        VALUES ($1::bigint, $3::bigint, 'Synthetic soon', '2026-10-15T08:00:00-04:00', true, $5::uuid),
               ($2::bigint, $4::bigint, 'Synthetic no deadline', NULL, true, $5::uuid)`,
      [soon, noDeadline, secondCourse, course.own, actor.instructor],
    )
    // Rostering enrolls the student in the second course through the trigger.
    for (const [examId, studentId] of [[soon, actor.student], [noDeadline, actor.student], [exam.published, peer]]) {
      await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [examId, studentId])
    }
    await addSubmission(exam.published, actor.student, 'error', false)
    submission = await addSubmission(exam.published, actor.student, 'uploaded', true)
    await addSubmission(exam.published, peer, 'graded', true)
    await addSubmission(exam.published, actor.studentRemoved, 'graded', true)
    await db.exec('SET LOCAL ROLE service_role')
  })

  it('keeps the RPC SECURITY INVOKER with an empty search path and service-role-only EXECUTE', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_student_exams_list(uuid)'::regprocedure
    `)
    assert.equal(rows[0].prosecdef, false)
    assert.ok(rows[0].proconfig.includes('search_path=""'))
    assert.equal(rows[0].service_execute, true)
    assert.equal(rows[0].anon_execute, false)
    assert.equal(rows[0].authenticated_execute, false)
  })

  it('lists published, actively rostered exams across courses with only the caller\'s active submission', async () => {
    const result = await listStudentExams()
    assert.deepEqual(Object.keys(result).sort(), ['exams', 'student_id'])
    assert.equal(result.student_id, actor.student)
    // Draft and hidden are unpublished; foreign is not rostered. Soonest
    // deadline first and no deadline last.
    assert.deepEqual(result.exams.map(item => item.exam_id), [soon, exam.published, noDeadline])
    for (const item of result.exams) {
      assert.deepEqual(Object.keys(item).sort(), ['course_id', 'due_at', 'exam_id', 'is_published', 'submission', 'title'])
      assert.equal(item.is_published, true)
    }
    const [first, second, third] = result.exams
    assert.equal(first.course_id, secondCourse)
    assert.equal(first.due_at, '2026-10-15T12:00:00.000000Z')
    assert.equal(first.submission, null)
    assert.equal(second.course_id, course.own)
    assertUtcIso(second.due_at)
    assert.deepEqual(second.submission, { submission_id: submission, status: 'uploaded' })
    assert.equal(third.due_at, null)
    assert.equal(third.submission, null)
  })

  it('orders exams with the same deadline by creation time, oldest first, then exam ID', async () => {
    // Give soon the published exam's deadline. soon has the higher ID but is
    // made older, so creation time, not ID, must decide.
    await db.query(`UPDATE public.exams SET due_at = (SELECT due_at FROM public.exams WHERE id = $2::bigint),
                      created_at = '2026-09-01T00:00:00Z' WHERE id = $1::bigint`, [soon, exam.published])
    await db.query("UPDATE public.exams SET created_at = '2026-09-02T00:00:00Z' WHERE id = $1::bigint", [exam.published])
    assert.deepEqual((await listStudentExams()).exams.map(item => item.exam_id), [soon, exam.published, noDeadline])
    await db.query("UPDATE public.exams SET created_at = '2026-09-03T00:00:00Z' WHERE id = $1::bigint", [soon])
    assert.deepEqual((await listStudentExams()).exams.map(item => item.exam_id), [exam.published, soon, noDeadline])
    // Same deadline and same creation time: the lower exam ID comes first.
    await db.query("UPDATE public.exams SET created_at = '2026-09-03T00:00:00Z' WHERE id = $1::bigint", [exam.published])
    assert.deepEqual((await listStudentExams()).exams.map(item => item.exam_id), [exam.published, soon, noDeadline])
  })

  it('shows each student only their own submission on a shared exam', async () => {
    const result = await listStudentExams(peer)
    assert.equal(result.student_id, peer)
    assert.deepEqual(result.exams.map(item => item.exam_id), [exam.published])
    assert.equal(result.exams[0].submission.status, 'graded')
    assert.notEqual(result.exams[0].submission.submission_id, submission)
  })

  it('returns an empty list for removed, unrostered, TA-role and staff callers', async () => {
    for (const caller of [actor.studentRemoved, actor.studentUnrostered, actor.taRostered, actor.instructor, actor.adminOutside]) {
      assert.deepEqual(await listStudentExams(caller), { student_id: caller, exams: [] }, caller)
    }
  })

  it('rejects inactive and missing accounts', async () => {
    await expectSqlState('PT401', () => listStudentExams(actor.inactive), 'Account is inactive or missing')
    await expectSqlState('PT401', () => listStudentExams(actor.missing), 'Account is inactive or missing')
  })

  it('drops an exam when the caller is no longer a student in its course', async () => {
    await db.query("UPDATE public.enrollments SET course_role = 'ta' WHERE course_id = $1::bigint AND user_id = $2::uuid", [secondCourse, actor.student])
    assert.deepEqual((await listStudentExams()).exams.map(item => item.exam_id), [exam.published, noDeadline])
    await db.query('DELETE FROM public.enrollments WHERE course_id = $1::bigint AND user_id = $2::uuid', [course.own, actor.student])
    assert.deepEqual((await listStudentExams()).exams, [])
  })

  it('reflects unpublishing, roster removal and resubmission immediately', async () => {
    await db.query('UPDATE public.exams SET is_published = false WHERE id = $1::bigint', [soon])
    await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE exam_id = $1::bigint AND student_id = $2::uuid", [noDeadline, actor.student])
    await db.query('UPDATE public.submissions SET is_active = false WHERE id = $1::bigint', [submission])
    const resubmitted = await addSubmission(exam.published, actor.student, 'transcribing', true)
    const { exams } = await listStudentExams()
    assert.deepEqual(exams.map(item => item.exam_id), [exam.published])
    assert.deepEqual(exams[0].submission, { submission_id: resubmitted, status: 'transcribing' })
  })
})

describe('exam creation RPC', () => {
  const body = () => ({
    course_id: course.own,
    title: 'Synthetic created exam',
    instructions: null,
    allow_multiple_attempts: false,
    questions: [
      { question_number: 1, prompt: 'Synthetic question one', sample_answer: 'Synthetic answer' },
      { question_number: 2, prompt: 'Synthetic question two', sample_answer: null },
    ],
    rubric: [
      {
        position: 1, name: 'Accuracy', description: 'Synthetic definition', max_points: '10.00',
        levels: [
          { label: 'Developing', points: '5.00', description: null },
          { label: 'Proficient', points: '10.00', description: 'Synthetic level' },
          { label: 'Beginning', points: '0.00', description: null },
        ],
      },
      { position: 2, name: 'Communication', description: null, max_points: '2.50', levels: [{ label: 'Clear', points: '2.50', description: null }] },
    ],
  })

  async function counts() {
    const { rows } = await db.query(`
      SELECT (SELECT count(*) FROM public.exams)::int AS exams,
             (SELECT count(*) FROM public.questions)::int AS questions,
             (SELECT count(*) FROM public.rubric_criteria)::int AS criteria,
             (SELECT count(*) FROM public.rubric_levels)::int AS levels,
             (SELECT count(*) FROM public.audit_logs)::int AS audits`)
    return rows[0]
  }

  it('keeps the RPC SECURITY INVOKER with an empty search path and service-role-only EXECUTE', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_exam_create(uuid,jsonb)'::regprocedure
    `)
    assert.equal(rows[0].prosecdef, false)
    assert.ok(rows[0].proconfig.includes('search_path=""'))
    assert.equal(rows[0].service_execute, true)
    assert.equal(rows[0].anon_execute, false)
    assert.equal(rows[0].authenticated_execute, false)
  })

  it('creates an unpublished draft with questions, rubric and levels, and returns it', async () => {
    const before = await counts()
    const created = await createExam(body())
    assert.deepEqual(Object.keys(created).sort(), [
      'allow_multiple_attempts', 'content_locked', 'course_id', 'created_at', 'due_at', 'exam_id', 'instructions',
      'is_published', 'questions', 'rubric', 'title', 'total_points', 'updated_at',
    ])
    assert.match(created.exam_id, /^[1-9][0-9]*$/)
    assert.equal(created.course_id, course.own)
    assert.equal(created.title, 'Synthetic created exam')
    assert.equal(created.instructions, null)
    assert.equal(created.allow_multiple_attempts, false)
    assert.equal(created.is_published, false)
    assert.equal(created.due_at, null)
    assert.equal(created.total_points, '12.50')
    assertUtcIso(created.created_at)
    assertUtcIso(created.updated_at)
    assert.deepEqual(created.questions.map(q => [q.question_number, q.prompt, q.sample_answer]), [
      [1, 'Synthetic question one', 'Synthetic answer'], [2, 'Synthetic question two', null],
    ])
    assert.deepEqual(created.rubric.map(c => [c.position, c.name, c.max_points]), [[1, 'Accuracy', '10.00'], [2, 'Communication', '2.50']])
    // Levels come back by points, highest first, whatever the request order.
    assert.deepEqual(created.rubric[0].levels.map(l => [l.label, l.points]), [['Proficient', '10.00'], ['Developing', '5.00'], ['Beginning', '0.00']])
    for (const id of [...created.questions.map(q => q.question_id), ...created.rubric.map(c => c.criterion_id), ...created.rubric.flatMap(c => c.levels.map(l => l.level_id))]) {
      assert.match(id, /^[1-9][0-9]*$/)
    }
    const after = await counts()
    assert.deepEqual(
      [after.exams - before.exams, after.questions - before.questions, after.criteria - before.criteria, after.levels - before.levels, after.audits - before.audits],
      [1, 2, 2, 4, 1],
    )
    const { rows } = await db.query(
      `SELECT e.created_by::text, e.is_published, e.due_at, a.actor_user_id::text, a.action, a.target_type, a.target_id, a.new_value
         FROM public.exams e JOIN public.audit_logs a ON a.target_id = e.id::text AND a.action = 'exam.created'
        WHERE e.id = $1::bigint`, [created.exam_id])
    assert.equal(rows[0].created_by, actor.instructor)
    assert.equal(rows[0].actor_user_id, actor.instructor)
    assert.equal(rows[0].target_type, 'exam')
    assert.deepEqual(rows[0].new_value, {
      course_id: course.own, title: 'Synthetic created exam', question_count: 2, criterion_count: 2, total_points: '12.50',
    })
    assert.equal(rows[0].new_value.prompt, undefined)
  })

  it('returns a revision the settings save accepts next', async () => {
    const created = await createExam(body())
    const saved = await saveSettings({ examId: created.exam_id, expected: created.updated_at, graders: [] })
    assert.equal(saved.is_published, true)
  })

  it('rejects inactive and missing callers, a missing course and non-instructors, saving nothing', async () => {
    const before = await counts()
    await expectSqlState('PT401', () => createExam(body(), actor.inactive))
    await expectSqlState('PT401', () => createExam(body(), actor.missing))
    await expectSqlState('PT404', () => createExam({ ...body(), course_id: course.missing }))
    for (const caller of [actor.taAssigned, actor.student, actor.adminOutside, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => createExam(body(), caller), 'Instructor access to this course is required')
    }
    assert.deepEqual(await counts(), before)
  })

  it('repeats the numbering, level and points checks', async () => {
    const before = await counts()
    const cases = [
      b => { b.questions[1].question_number = 3 },
      b => { b.questions = [b.questions[1], b.questions[0]] },
      b => { b.rubric[1].position = 1 },
      b => { b.rubric[1].levels = [] },
      b => { b.rubric[0].levels[1].points = '10.01' },
      b => { b.questions = [] },
      b => { delete b.rubric },
    ]
    for (const change of cases) {
      const changed = body()
      change(changed)
      await expectSqlState('PT422', () => createExam(changed))
    }
    assert.deepEqual(await counts(), before)
  })

  it('creates an exam without a rubric, defaulting to multiple attempts', async () => {
    const changed = body()
    changed.rubric = []
    delete changed.allow_multiple_attempts
    const created = await createExam(changed)
    assert.deepEqual([created.rubric, created.total_points, created.allow_multiple_attempts, created.questions.length], [[], '0.00', true, 2])
    const { rows } = await db.query(
      "SELECT new_value FROM public.audit_logs WHERE action = 'exam.created' AND target_id = $1", [created.exam_id])
    assert.equal(rows[0].new_value.criterion_count, 0)
    assert.equal(rows[0].new_value.total_points, '0.00')
  })

  it('totals up to 20 criteria at the maximum points', async () => {
    const changed = body()
    changed.rubric = Array.from({ length: 20 }, (_, i) => ({
      position: i + 1, name: `Criterion ${i + 1}`, description: null, max_points: '999.99',
      levels: [{ label: 'Full', points: '999.99', description: null }],
    }))
    assert.equal((await createExam(changed)).total_points, '19999.80')
  })

  it('saves nothing when a later insert fails', async () => {
    const before = await counts()
    const changed = body()
    // The schema's exact-case UNIQUE (criterion_id, label) fails on the
    // second criterion's levels, after the exam and questions were inserted.
    changed.rubric[1].levels = [
      { label: 'Same', points: '1.00', description: null },
      { label: 'Same', points: '2.00', description: null },
    ]
    await expectSqlState('23505', () => createExam(changed))
    assert.deepEqual(await counts(), before)
  })
})

describe('exam create and read lifecycle (task 6.8)', () => {
  const draftBody = () => ({
    course_id: course.own,
    title: 'Synthetic lifecycle exam',
    instructions: 'Synthetic instructions\nsecond line',
    allow_multiple_attempts: false,
    questions: [
      { question_number: 1, prompt: 'Synthetic prompt one', sample_answer: 'Synthetic sample' },
      { question_number: 2, prompt: 'Synthetic prompt two', sample_answer: null },
      { question_number: 3, prompt: 'Synthetic prompt three', sample_answer: null },
    ],
    rubric: [
      {
        position: 1, name: 'Accuracy', description: 'Synthetic definition', max_points: '8.00',
        levels: [
          { label: 'Proficient', points: '8.00', description: 'Synthetic top' },
          { label: 'Beginning', points: '0.00', description: null },
        ],
      },
    ],
  })

  async function storedContent(examId) {
    const { rows } = await db.query(`
      SELECT jsonb_build_object(
        'exam', (SELECT jsonb_build_object('course_id', course_id::text, 'title', title, 'instructions', instructions,
                   'allow_multiple_attempts', allow_multiple_attempts, 'is_published', is_published,
                   'due_at', due_at, 'created_by', created_by::text)
                 FROM public.exams WHERE id = $1::bigint),
        'questions', (SELECT jsonb_agg(jsonb_build_array(question_number, prompt, sample_answer) ORDER BY question_number)
                      FROM public.questions WHERE exam_id = $1::bigint),
        'rubric', (SELECT jsonb_agg(jsonb_build_array(c.position, c.name, c.description, c.max_points::text,
                     (SELECT jsonb_agg(jsonb_build_array(l.label, l.points::text, l.description) ORDER BY l.points DESC)
                      FROM public.rubric_levels l WHERE l.criterion_id = c.id)) ORDER BY c.position)
                   FROM public.rubric_criteria c WHERE c.exam_id = $1::bigint)
      ) AS content`, [examId])
    return rows[0].content
  }

  it('stores exactly the submitted content', async () => {
    const body = draftBody()
    const created = await createExam(body)
    assert.deepEqual(await storedContent(created.exam_id), {
      exam: {
        course_id: course.own, title: body.title, instructions: body.instructions, allow_multiple_attempts: false,
        is_published: false, due_at: null, created_by: actor.instructor,
      },
      questions: body.questions.map(q => [q.question_number, q.prompt, q.sample_answer]),
      rubric: [[1, 'Accuracy', 'Synthetic definition', '8.00', [['Proficient', '8.00', 'Synthetic top'], ['Beginning', '0.00', null]]]],
    })
  })

  it('shows a new draft to course instructors only', async () => {
    const created = await createExam(draftBody())
    for (const caller of [actor.instructor, actor.coInstructor]) {
      const visible = await readVisible(created.exam_id, caller)
      assert.deepEqual(visible, {
        exam_id: created.exam_id, course_id: course.own, title: 'Synthetic lifecycle exam',
        instructions: 'Synthetic instructions\nsecond line', due_at: null, is_published: false,
      })
      assert.ok((await listVisible(caller)).some(item => item.exam_id === created.exam_id))
      const settings = await readSettings(created.exam_id, caller)
      assert.deepEqual([settings.is_published, settings.due_at, settings.grader_ids, settings.updated_at], [false, null, [], created.updated_at])
    }
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.student])
    for (const caller of [actor.taAssigned, actor.student, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => readVisible(created.exam_id, caller))
    }
    assert.ok(!(await listVisible(actor.taAssigned)).some(item => item.exam_id === created.exam_id))
    assert.ok(!(await listVisible(actor.student)).some(item => item.exam_id === created.exam_id))
    assert.ok(!(await listStudentExams()).exams.some(item => item.exam_id === created.exam_id))
  })

  it('becomes visible to assigned graders and rostered students once published through settings', async () => {
    const created = await createExam(draftBody())
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.student])
    const saved = await saveSettings({
      examId: created.exam_id, expected: created.updated_at, graders: [actor.taAssigned],
      dueAt: '2026-11-01T20:00:00Z', published: true,
    })
    assert.equal(saved.is_published, true)
    assert.notEqual(saved.updated_at, created.updated_at)

    assert.equal((await readVisible(created.exam_id, actor.taAssigned)).is_published, true)
    assert.equal((await readVisible(created.exam_id, actor.student)).due_at, '2026-11-01T20:00:00.000000Z')
    assert.ok((await listVisible(actor.student)).some(item => item.exam_id === created.exam_id))
    const listed = (await listStudentExams()).exams.find(item => item.exam_id === created.exam_id)
    assert.deepEqual(listed, {
      exam_id: created.exam_id, course_id: course.own, title: 'Synthetic lifecycle exam',
      due_at: '2026-11-01T20:00:00.000000Z', is_published: true, submission: null,
    })
    for (const caller of [actor.taUnassigned, actor.studentUnrostered, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => readVisible(created.exam_id, caller))
    }
    // The create revision is used up; a second save with it is stale.
    await expectSqlState('PT409', () => saveSettings({ examId: created.exam_id, expected: created.updated_at, graders: [] }))
  })

  it('gives every created exam its own IDs and lists them all for the instructor', async () => {
    const first = await createExam(draftBody())
    const second = await createExam({ ...draftBody(), title: 'Second synthetic lifecycle exam' })
    assert.notEqual(first.exam_id, second.exam_id)
    const firstIds = [...first.questions.map(q => q.question_id), ...first.rubric.map(c => c.criterion_id)]
    for (const id of [...second.questions.map(q => q.question_id), ...second.rubric.map(c => c.criterion_id)]) {
      assert.ok(!firstIds.includes(id))
    }
    const listed = (await listVisible()).map(item => item.exam_id)
    assert.ok(listed.includes(first.exam_id) && listed.includes(second.exam_id))
  })
})

describe('verified-account lookup for rosters', () => {
  // Privileges and verified-only results are covered in roster.integration.test.mjs.
  it('lets service_role learn verification without reading auth.users itself', async () => {
    await db.exec('RESET ROLE')
    await db.query("UPDATE auth.users SET email_confirmed_at = '2026-10-01T00:00:00Z' WHERE id = $1::uuid", [actor.student])
    await db.exec('SET LOCAL ROLE service_role')
    await expectSqlState('42501', () => db.query('SELECT email_confirmed_at FROM auth.users LIMIT 1'))
    const { rows, fields } = await db.query('SELECT * FROM public.viva_verified_accounts($1::text[])', [['synthetic-student@vt.edu']])
    assert.deepEqual(fields.map(field => field.name), ['email', 'user_id'])
    assert.deepEqual(rows, [{ email: 'synthetic-student@vt.edu', user_id: actor.student }])
  })
})

describe('exam update RPC (PUT /UpdateAssignment)', () => {
  const draft = () => ({
    course_id: course.own, title: 'Synthetic editable exam', instructions: 'Synthetic instructions', allow_multiple_attempts: true,
    questions: [
      { question_number: 1, prompt: 'Synthetic prompt one', sample_answer: null },
      { question_number: 2, prompt: 'Synthetic prompt two', sample_answer: null },
    ],
    rubric: [],
  })
  const rubric = [{
    position: 1, name: 'Accuracy', description: null, max_points: '6.00',
    levels: [{ label: 'Full', points: '6.00', description: null }, { label: 'None', points: '0.00', description: null }],
  }]

  async function snapshot(examId) {
    const { rows } = await db.query('SELECT public.viva_exam_content($1::bigint) AS content', [examId])
    return rows[0].content
  }

  it('keeps every update function SECURITY INVOKER and service-role only', async () => {
    for (const signature of [
      'public.viva_exam_update(uuid,bigint,timestamptz,jsonb)', 'public.viva_exam_content(bigint)',
      'public.viva_exam_check_content(jsonb,jsonb)', 'public.viva_exam_replace_questions(bigint,jsonb)',
      'public.viva_exam_replace_rubric(bigint,jsonb)',
    ]) {
      const { rows } = await db.query(`
        SELECT p.prosecdef, p.proconfig,
               has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
               has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
               has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
        FROM pg_proc p WHERE p.oid = $1::regprocedure`, [signature])
      assert.equal(rows[0].prosecdef, false, signature)
      assert.ok(rows[0].proconfig.includes('search_path=""'), signature)
      assert.deepEqual([rows[0].service_execute, rows[0].anon_execute, rows[0].authenticated_execute], [true, false, false], signature)
    }
  })

  it('adds a rubric to an exam created without one', async () => {
    const created = await createExam(draft())
    const updated = await updateExam(created.exam_id, created.updated_at, { rubric })
    assert.equal(updated.total_points, '6.00')
    assert.deepEqual(updated.rubric.map(c => [c.name, c.levels.map(l => l.points)]), [['Accuracy', ['6.00', '0.00']]])
    // Questions were not sent, so they are untouched, IDs included.
    assert.deepEqual(updated.questions, created.questions)
    assert.ok(updated.updated_at > created.updated_at)
  })

  it('replaces questions and changes only the fields sent', async () => {
    const created = await createExam(draft())
    const updated = await updateExam(created.exam_id, created.updated_at, {
      instructions: null,
      questions: [{ question_number: 1, prompt: 'Synthetic replacement', sample_answer: 'Synthetic sample' }],
    })
    assert.equal(updated.title, 'Synthetic editable exam')
    assert.equal(updated.instructions, null)
    assert.equal(updated.allow_multiple_attempts, true)
    assert.deepEqual(updated.questions.map(q => [q.question_number, q.prompt, q.sample_answer]), [[1, 'Synthetic replacement', 'Synthetic sample']])
    assert.ok(!created.questions.some(q => q.question_id === updated.questions[0].question_id))
    const titled = await updateExam(created.exam_id, updated.updated_at, { title: 'Synthetic renamed', allow_multiple_attempts: false })
    assert.deepEqual([titled.title, titled.allow_multiple_attempts, titled.questions], ['Synthetic renamed', false, updated.questions])
  })

  it('records the changed fields in the audit log and hands the settings save a fresh revision', async () => {
    const created = await createExam(draft())
    const updated = await updateExam(created.exam_id, created.updated_at, { title: 'Synthetic audited', rubric })
    const { rows } = await db.query(
      "SELECT actor_user_id::text, new_value FROM public.audit_logs WHERE action = 'exam.updated' AND target_id = $1", [created.exam_id])
    assert.equal(rows[0].actor_user_id, actor.instructor)
    assert.deepEqual(rows[0].new_value, { changed: ['rubric', 'title'], question_count: 2, criterion_count: 1, total_points: '6.00' })
    const saved = await saveSettings({ examId: created.exam_id, expected: updated.updated_at, graders: [] })
    assert.equal(saved.is_published, true)
    await expectSqlState('PT409', () => updateExam(created.exam_id, updated.updated_at, { title: 'Stale' }))
  })

  it('rejects callers and stale revisions in order, changing nothing', async () => {
    const created = await createExam(draft())
    const before = await snapshot(created.exam_id)
    await expectSqlState('PT401', () => updateExam(created.exam_id, created.updated_at, { title: 'x' }, actor.inactive))
    await expectSqlState('PT404', () => updateExam(exam.missing, created.updated_at, { title: 'x' }))
    for (const caller of [actor.taAssigned, actor.student, actor.adminOutside, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => updateExam(created.exam_id, created.updated_at, { title: 'x' }, caller))
    }
    await expectSqlState('PT409', () => updateExam(created.exam_id, '2026-01-01T00:00:00Z', { title: 'x' }))
    assert.deepEqual(await snapshot(created.exam_id), before)
  })

  it('rejects invalid changes, changing nothing', async () => {
    const created = await createExam(draft())
    const before = await snapshot(created.exam_id)
    for (const changes of [
      {}, { course_id: course.foreign }, { is_published: true }, { title: null }, { allow_multiple_attempts: 'yes' },
      { questions: [] }, { questions: [{ question_number: 2, prompt: 'x', sample_answer: null }] },
      { rubric: [{ ...rubric[0], position: 2 }] }, { rubric: [{ ...rubric[0], levels: [] }] },
      { rubric: [{ ...rubric[0], levels: [{ label: 'Too many', points: '6.01', description: null }] }] },
    ]) {
      await expectSqlState('PT422', () => updateExam(created.exam_id, created.updated_at, changes), undefined)
    }
    assert.deepEqual(await snapshot(created.exam_id), before)
  })

  it('locks questions and rubric after the first submission but keeps the title editable', async () => {
    const created = await createExam(draft())
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.student])
    await db.query(
      `INSERT INTO public.submissions (exam_id, student_id, video_r2_key, is_active) VALUES ($1::bigint, $2::uuid, $3, false)`,
      [created.exam_id, actor.student, `synthetic/${created.exam_id}/old.mp4`])
    const before = await snapshot(created.exam_id)
    for (const changes of [{ rubric }, { questions: [{ question_number: 1, prompt: 'Changed', sample_answer: null }] }, { title: 'x', rubric: [] }]) {
      await expectSqlState('PT423', () => updateExam(created.exam_id, created.updated_at, changes), 'Questions and rubric are locked after the first submission')
    }
    assert.deepEqual(await snapshot(created.exam_id), before)
    const renamed = await updateExam(created.exam_id, created.updated_at, { title: 'Synthetic renamed after submission', instructions: 'Clarified' })
    assert.deepEqual([renamed.title, renamed.instructions, renamed.questions], ['Synthetic renamed after submission', 'Clarified', before.questions])
  })
})

describe('exam read for editing (GET /exams/{exam_id}/content)', () => {
  const body = () => ({
    course_id: course.own, title: 'Synthetic content exam', instructions: null,
    questions: [{ question_number: 1, prompt: 'Synthetic prompt', sample_answer: 'Synthetic secret sample' }],
    rubric: [{ position: 1, name: 'Accuracy', description: null, max_points: '4.00', levels: [{ label: 'Full', points: '4.00', description: null }] }],
  })

  it('is SECURITY INVOKER and service-role only', async () => {
    const { rows } = await db.query(`
      SELECT p.prosecdef, p.proconfig,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid = 'public.viva_exam_read_content(uuid,bigint)'::regprocedure`)
    assert.equal(rows[0].prosecdef, false)
    assert.ok(rows[0].proconfig.includes('search_path=""'))
    assert.deepEqual([rows[0].service_execute, rows[0].anon_execute, rows[0].authenticated_execute], [true, false, false])
  })

  it('returns exactly what create and update returned, to every course instructor', async () => {
    const created = await createExam(body())
    assert.equal(created.content_locked, false)
    for (const caller of [actor.instructor, actor.coInstructor]) assert.deepEqual(await readContent(created.exam_id, caller), created)
    const updated = await updateExam(created.exam_id, created.updated_at, { title: 'Synthetic reopened' })
    assert.deepEqual(await readContent(created.exam_id), updated)
  })

  it('keeps sample answers from TAs, students, admins and other instructors', async () => {
    const created = await createExam(body())
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.student])
    await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.taAssigned])
    for (const caller of [actor.taAssigned, actor.student, actor.adminOutside, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => readContent(created.exam_id, caller), 'Instructor access to this course is required')
    }
    await expectSqlState('PT404', () => readContent(exam.missing))
    await expectSqlState('PT401', () => readContent(created.exam_id, actor.inactive))
    await expectSqlState('PT401', () => readContent(created.exam_id, actor.missing))
  })

  it('reports content_locked once a student has submitted', async () => {
    const created = await createExam(body())
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id) VALUES ($1::bigint, $2::uuid)', [created.exam_id, actor.student])
    await db.query('INSERT INTO public.submissions (exam_id, student_id, video_r2_key) VALUES ($1::bigint, $2::uuid, $3)',
      [created.exam_id, actor.student, `synthetic/${created.exam_id}/locked.mp4`])
    assert.equal((await readContent(created.exam_id)).content_locked, true)
  })
})
