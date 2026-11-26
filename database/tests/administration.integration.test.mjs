/**
 * Administration (section 32): accounts, courses and course staff in real PostgreSQL/WASM.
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
  admin: uid(1),
  admin2: uid(2),
  instructor: uid(3),
  instructor2: uid(4),
  otherInstructor: uid(5),
  ta: uid(6),
  student: uid(7),
  outsider: uid(8),
  inactive: uid(9),
  missing: uid(99),
}
const email = name => `synthetic-${name.toLowerCase()}@vt.edu`
const course = { own: '9007199254740993', other: '9007199254740994' }
const exam = { open: '9223372036854775600', approved: '9223372036854775601' }

const call = (sql, params) => db.query(sql, params).then(({ rows }) => rows[0].result)
const usersList = caller => call('SELECT public.viva_admin_users_list($1::uuid) AS result', [caller])
const userCheck = (caller, target) => call('SELECT public.viva_admin_user_check($1::uuid, $2::uuid) AS result', [caller, target])
const setRole = (caller, target, role) =>
  call('SELECT public.viva_admin_user_role_set($1::uuid, $2::uuid, $3) AS result', [caller, target, role])
const setActive = (caller, target, active) =>
  call('SELECT public.viva_admin_user_active_set($1::uuid, $2::uuid, $3) AS result', [caller, target, active])
const createCourse = (caller, code, title = 'Synthetic course', term = 'Synthetic 2026', section = null) =>
  call('SELECT public.viva_course_create($1::uuid, $2, $3, $4, $5) AS result', [caller, code, title, term, section])
const coursesList = caller => call('SELECT public.viva_admin_courses_list($1::uuid) AS result', [caller])
const staffRead = (caller, courseId) => call('SELECT public.viva_course_staff_read($1::uuid, $2::bigint) AS result', [caller, courseId])
const staffUpdate = (caller, courseId, who, role, action) =>
  call('SELECT public.viva_course_staff_update($1::uuid, $2::bigint, $3, $4, $5) AS result', [caller, courseId, who, role, action])

// Each call is its own statement, so a refused call has already rolled back.
async function expectSqlState(code, run, message) {
  await assert.rejects(run, error => {
    assert.equal(error.code, code, error.message)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

const audits = action => db.query('SELECT * FROM public.audit_logs WHERE action = $1 ORDER BY id', [action]).then(({ rows }) => rows)
const roleOf = id => db.query('SELECT role, is_active FROM public.users WHERE id = $1::uuid', [id]).then(({ rows }) => rows[0])
const staffRoles = result => Object.fromEntries(result.staff.map(member => [member.email, member.course_role]))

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
  // Section 32 is applied on its own to databases built from an earlier
  // schema, so rerunning it must stay safe.
  const section32 = schema.indexOf('-- 32. SERVER-ONLY ADMINISTRATION')
  assert.ok(section32 > 0)
  await db.exec(schema.slice(section32))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [id, email(name), JSON.stringify({ full_name: `Fixture ${name}` })])
  }
  await db.query("UPDATE public.users SET role = 'admin' WHERE id = ANY($1::uuid[])", [[actor.admin, actor.admin2]])
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = ANY($1::uuid[])",
    [[actor.instructor, actor.instructor2, actor.otherInstructor, actor.inactive]])
  await db.query('UPDATE public.users SET is_active = false WHERE id = $1::uuid', [actor.inactive])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $4::uuid)`,
    [course.own, course.other, actor.instructor, actor.otherInstructor])
  await db.query(
    `INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES
      ($1::bigint, $3::uuid, 'instructor'), ($1::bigint, $4::uuid, 'student'),
      ($2::bigint, $5::uuid, 'instructor')`,
    [course.own, course.other, actor.instructor, actor.student, actor.otherInstructor])
  await db.query(
    `INSERT INTO public.exams (id, course_id, title, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, $3::bigint, 'Open exam', $4::uuid), ($2::bigint, $3::bigint, 'Approved exam', $4::uuid)`,
    [exam.open, exam.approved, course.own, actor.instructor])
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

describe('accounts (admin only)', () => {
  it('lists every account for an admin, ordered by email', async () => {
    const result = await usersList(actor.admin)
    assert.equal(result.truncated, false)
    const emails = result.users.map(user => user.email)
    assert.deepEqual(emails, [...emails].sort())
    const ta = result.users.find(user => user.user_id === actor.ta)
    assert.deepEqual(Object.keys(ta).sort(), ['created_at', 'email', 'full_name', 'is_active', 'role', 'user_id'])
    assert.equal(ta.role, 'student')
    assert.match(ta.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  })

  it('refuses non-admins and inactive or missing callers', async () => {
    await expectSqlState('PT403', usersList(actor.instructor), 'Administration is not permitted')
    await expectSqlState('PT403', usersList(actor.student))
    await expectSqlState('PT401', usersList(actor.inactive))
    await expectSqlState('PT401', usersList(actor.missing))
  })

  it('checks a change before Supabase Auth is touched', async () => {
    assert.equal((await userCheck(actor.admin, actor.ta)).email, email('ta'))
    await expectSqlState('PT403', userCheck(actor.admin, actor.admin), 'You cannot change your own account')
    await expectSqlState('PT404', userCheck(actor.admin, actor.missing), 'User not found')
    await expectSqlState('PT422', userCheck(actor.admin, null), 'A user ID is required')
    await expectSqlState('PT403', userCheck(actor.instructor, actor.ta))
  })

  it('changes a role with one audit row, and an unchanged role writes none (case 14)', async () => {
    const before = (await audits('user.role_changed')).length
    const result = await setRole(actor.admin, actor.instructor2, 'student')
    assert.equal(result.role, 'student')
    assert.equal((await roleOf(actor.instructor2)).role, 'student')
    const rows = await audits('user.role_changed')
    assert.equal(rows.length, before + 1)
    assert.deepEqual([rows.at(-1).old_value, rows.at(-1).new_value, rows.at(-1).target_id, rows.at(-1).actor_user_id],
      [{ role: 'instructor' }, { role: 'student' }, actor.instructor2, actor.admin])
    await setRole(actor.admin, actor.instructor2, 'student')
    assert.equal((await audits('user.role_changed')).length, before + 1)
    await setRole(actor.admin, actor.instructor2, 'instructor')
  })

  it('refuses own-account changes, unknown roles and non-admins (cases 3-5)', async () => {
    await expectSqlState('PT403', setRole(actor.admin, actor.admin, 'student'))
    await expectSqlState('PT403', setRole(actor.instructor, actor.ta, 'instructor'))
    for (const role of ['ta', 'Admin', '', null]) {
      await expectSqlState('PT422', setRole(actor.admin, actor.ta, role), 'Role must be student, instructor or admin')
    }
    assert.equal((await roleOf(actor.ta)).role, 'student')
  })

  it('deactivates and reactivates with audit rows; the deactivated account is locked out', async () => {
    const result = await setActive(actor.admin, actor.outsider, false)
    assert.equal(result.is_active, false)
    await expectSqlState('PT401', staffRead(actor.outsider, course.own))
    assert.equal((await audits('user.deactivated')).at(-1).target_id, actor.outsider)
    await setActive(actor.admin, actor.outsider, false)
    assert.equal((await audits('user.deactivated')).length, 1)
    assert.equal((await setActive(actor.admin, actor.outsider, true)).is_active, true)
    assert.equal((await audits('user.reactivated')).length, 1)
    await expectSqlState('PT403', setActive(actor.admin, actor.admin, false))
    await expectSqlState('PT422', setActive(actor.admin, actor.outsider, null))
  })

  it('lets one admin change another, but never leaves the caller without admin', async () => {
    assert.equal((await setRole(actor.admin2, actor.admin, 'instructor')).role, 'instructor')
    await expectSqlState('PT403', setRole(actor.admin, actor.admin2, 'student'))
    await setRole(actor.admin2, actor.admin, 'admin')
  })
})

describe('courses', () => {
  it('lets an instructor create a course and become its instructor', async () => {
    const result = await createCourse(actor.instructor2, ' SYN 3 ', ' New course ', 'Synthetic 2026', ' ')
    assert.deepEqual({ ...result, course_id: undefined },
      { course_id: undefined, code: 'SYN 3', title: 'New course', term: 'Synthetic 2026', section: '001' })
    const staff = await staffRead(actor.instructor2, result.course_id)
    assert.deepEqual(staffRoles(staff), { [email('instructor2')]: 'instructor' })
    const audit = (await audits('course.created')).at(-1)
    assert.equal(audit.target_id, result.course_id)
    assert.equal(audit.actor_user_id, actor.instructor2)
  })

  it('refuses a duplicate code, term and section, bad fields and non-instructors', async () => {
    await expectSqlState('PT409', createCourse(actor.instructor, 'SYN1'), 'A course with this code, term and section already exists')
    await expectSqlState('PT422', createCourse(actor.instructor, ' ', 'Title'))
    await expectSqlState('PT422', createCourse(actor.instructor, 'X'.repeat(41)))
    await expectSqlState('PT422', createCourse(actor.instructor, 'SYN9', 'Title', 'Term', 'S'.repeat(21)))
    await expectSqlState('PT403', createCourse(actor.admin, 'SYN9'), 'Only instructors can create courses')
    await expectSqlState('PT403', createCourse(actor.student, 'SYN9'))
    await expectSqlState('PT401', createCourse(actor.inactive, 'SYN9'))
  })

  it('lists every course with its instructors for an admin only', async () => {
    const result = await coursesList(actor.admin)
    const own = result.courses.find(item => item.course_id === course.own)
    assert.deepEqual(own.instructors.map(person => person.email), [email('instructor')])
    await expectSqlState('PT403', coursesList(actor.instructor))
  })
})

describe('course staff', () => {
  it('shows instructors first, then TAs, to the course instructor and admins only', async () => {
    const result = await staffRead(actor.instructor, course.own)
    assert.equal(result.course_id, course.own)
    assert.deepEqual(staffRoles(result), { [email('instructor')]: 'instructor' })
    assert.equal((await staffRead(actor.admin, course.own)).course_id, course.own)
    await expectSqlState('PT403', staffRead(actor.otherInstructor, course.own), 'Course staff access is not permitted')
    await expectSqlState('PT403', staffRead(actor.student, course.own))
    await expectSqlState('PT404', staffRead(actor.admin, '9007199254740999'), 'Course not found')
    await expectSqlState('PT422', staffRead(actor.admin, '0'))
  })

  it('lets the course instructor add a TA by email, once', async () => {
    const result = await staffUpdate(actor.instructor, course.own, ` ${email('ta').toUpperCase()} `, 'ta', 'add')
    assert.equal(staffRoles(result)[email('ta')], 'ta')
    assert.deepEqual(result.staff.map(member => member.course_role), ['instructor', 'ta'])
    const count = (await audits('course.staff_added')).length
    await staffUpdate(actor.instructor, course.own, email('ta'), 'ta', 'add')
    assert.equal((await audits('course.staff_added')).length, count)
  })

  it('refuses TA changes by anyone but the course instructor (cases 6, 7)', async () => {
    await expectSqlState('PT403', staffUpdate(actor.otherInstructor, course.own, email('outsider'), 'ta', 'add'),
      'Course staff change is not permitted')
    await expectSqlState('PT403', staffUpdate(actor.ta, course.own, email('outsider'), 'ta', 'add'))
    await expectSqlState('PT403', staffUpdate(actor.admin, course.own, email('outsider'), 'ta', 'add'))
  })

  it('asks for an existing, active account and refuses students of the course (case 8)', async () => {
    await expectSqlState('PT404', staffUpdate(actor.instructor, course.own, 'nobody-synthetic@vt.edu', 'ta', 'add'),
      'No active account uses this email')
    await expectSqlState('PT404', staffUpdate(actor.instructor, course.own, email('inactive'), 'ta', 'add'))
    await expectSqlState('PT409', staffUpdate(actor.instructor, course.own, email('student'), 'ta', 'add'),
      'This person is a student in this course')
    await expectSqlState('PT409', staffUpdate(actor.instructor, course.own, email('instructor'), 'ta', 'add'),
      'This person is already an instructor of this course')
    await expectSqlState('PT422', staffUpdate(actor.instructor, course.own, email('outsider'), 'student', 'add'))
    await expectSqlState('PT422', staffUpdate(actor.instructor, course.own, email('outsider'), 'ta', 'promote'))
  })

  it('lets an admin add a co-instructor, who needs the instructor account role', async () => {
    await expectSqlState('PT409', staffUpdate(actor.admin, course.own, email('outsider'), 'instructor', 'add'),
      'A co-instructor needs the instructor account role')
    await expectSqlState('PT403', staffUpdate(actor.instructor, course.own, email('instructor2'), 'instructor', 'add'))
    const result = await staffUpdate(actor.admin, course.own, email('instructor2'), 'instructor', 'add')
    assert.equal(staffRoles(result)[email('instructor2')], 'instructor')
  })

  it('removes a TA, keeping their scores and approved assignments', async () => {
    await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $3::uuid), ($2::bigint, $3::uuid)',
      [exam.open, exam.approved, actor.ta])
    const result = await staffUpdate(actor.instructor, course.own, email('ta'), 'ta', 'remove')
    assert.equal(staffRoles(result)[email('ta')], undefined)
    const { rows } = await db.query('SELECT exam_id::text FROM public.exam_graders WHERE grader_id = $1::uuid', [actor.ta])
    assert.deepEqual(rows.map(row => row.exam_id), [exam.approved])
    const audit = (await audits('course.staff_removed')).at(-1)
    assert.deepEqual([audit.old_value.course_role, audit.new_value], ['ta', { exam_graders_removed: 1 }])
    await expectSqlState('PT404', staffUpdate(actor.instructor, course.own, email('ta'), 'ta', 'remove'),
      'This person is not on the course staff')
  })

  it('keeps at least one instructor on a course', async () => {
    await staffUpdate(actor.admin, course.own, email('instructor2'), 'instructor', 'remove')
    await expectSqlState('PT409', staffUpdate(actor.admin, course.own, email('instructor'), 'instructor', 'remove'),
      'A course must keep at least one instructor')
  })

  it('upgrades a TA to co-instructor', async () => {
    await staffUpdate(actor.otherInstructor, course.other, email('instructor2'), 'ta', 'add')
    const result = await staffUpdate(actor.admin, course.other, email('instructor2'), 'instructor', 'add')
    assert.equal(staffRoles(result)[email('instructor2')], 'instructor')
    assert.deepEqual((await audits('course.staff_added')).at(-1).old_value, { course_role: 'ta' })
  })
})

describe('privileges', () => {
  it('lets only service_role run the section 32 functions', async () => {
    const { rows } = await db.query(`
      SELECT p.proname,
             has_function_privilege('service_role', p.oid, 'EXECUTE') AS service,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
      FROM pg_proc AS p JOIN pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND (p.proname LIKE 'viva_admin_%' OR p.proname LIKE 'viva_course_%')`)
    assert.equal(rows.length, 13)
    for (const row of rows) assert.deepEqual([row.proname, row.service, row.anon, row.authenticated], [row.proname, true, false, false])
  })
})
