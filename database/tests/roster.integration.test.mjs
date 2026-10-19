/**
 * Roster RPCs (tasks 7.3, 7.4) in real PostgreSQL/WASM.
 * From database/, run npm ci followed by npm test with Node >=22.22.3.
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
  ta: uid(2),
  student: uid(3),
  removed: uid(4),
  inactive: uid(5),
  foreignInstructor: uid(6),
  adminOutside: uid(7),
  verifiedNew: uid(8),
  mixedCase: uid(9),
  deactivated: uid(10),
  unverified: uid(11),
  missing: uid(99),
}
const email = name => (name === 'mixedCase' ? 'Synthetic-MixedCase@VT.edu' : `synthetic-${name.toLowerCase()}@vt.edu`)
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { roster: '9223372036854775700', foreign: '9223372036854775701', missing: '9223372036854775702' }

// Expected prosecdef per signature; only the helper may read auth.users.
const ROSTER_FUNCTIONS = {
  'public.viva_verified_accounts(text[])': true,
  'public.viva_roster_read(bigint,uuid)': false,
  'public.viva_roster_write(bigint,uuid,text[],text[],text)': false,
}

async function jsonRpc(sql, values) {
  const { rows } = await db.query(`SELECT ${sql} AS result`, values)
  return rows[0].result
}

function read(examId = exam.roster, caller = actor.instructor) {
  return jsonRpc('public.viva_roster_read($1::bigint, $2::uuid)', [examId, caller])
}

function write(add, remove = [], rev = null, caller = actor.instructor, examId = exam.roster) {
  return jsonRpc('public.viva_roster_write($1::bigint, $2::uuid, $3::text[], $4::text[], $5::text)', [examId, caller, add, remove, rev])
}

const counts = r => ({ added: r.added, invited: r.invited, removed: r.removed, skipped: r.skipped })

// Every roster row of the exam plus course enrollments, for no-write assertions.
async function snapshot() {
  const { rows } = await db.query(`
    SELECT (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM public.exam_assignments a WHERE a.exam_id = $1::bigint) AS assignments,
           (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.roster_invites i WHERE i.exam_id = $1::bigint) AS invites,
           (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.enrollments e) AS enrollments`, [exam.roster])
  return rows[0]
}

async function expectSqlState(code, call) {
  // A failed statement aborts the transaction; recover so later assertions run.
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
  const schema = await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8')
  await db.exec(schema)
  // Section 12 is also applied on its own to existing databases.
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
      'INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES ($1::uuid, $2, $3::jsonb, $4::timestamptz)',
      [id, email(name), JSON.stringify({ full_name: `Fixture ${name}` }), name === 'unverified' ? null : '2026-10-01T00:00:00Z'],
    )
  }
  await db.query("UPDATE public.users SET role = 'instructor' WHERE id = $1::uuid", [actor.instructor])
  await db.query("UPDATE public.users SET role = 'admin' WHERE id = $1::uuid", [actor.adminOutside])
  await db.query('UPDATE public.users SET is_active = false WHERE id = ANY($1::uuid[])', [[actor.inactive, actor.deactivated]])
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
      VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $3::uuid),
             ($2::bigint, 'SYN2', 'Other synthetic course', 'Synthetic 2026', $3::uuid)`,
    [course.own, course.foreign, actor.instructor],
  )
  for (const [courseId, name, role] of [
    [course.own, 'instructor', 'instructor'], [course.own, 'ta', 'ta'], [course.own, 'student', 'student'],
    [course.own, 'removed', 'student'], [course.own, 'inactive', 'instructor'],
    [course.foreign, 'foreignInstructor', 'instructor'],
  ]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [courseId, actor[name], role])
  }
  for (const [id, courseId] of [[exam.roster, course.own], [exam.foreign, course.foreign]]) {
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', false, $3::uuid)`,
      [id, courseId, actor.instructor],
    )
  }
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3), ($1::bigint, $4::uuid, $5)',
    [exam.roster, actor.student, 'active', actor.removed, 'removed'])
  await db.query("INSERT INTO public.roster_invites (exam_id, email, invited_by) VALUES ($1::bigint, 'synthetic-pending@vt.edu', $2::uuid)",
    [exam.roster, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('roster read', () => {
  it('lists active assignments and pending invites sorted by email', async () => {
    const r = await read()
    assert.deepEqual(Object.keys(r).sort(), ['exam_id', 'revision', 'roster'])
    assert.equal(r.exam_id, exam.roster)
    assert.deepEqual(r.roster, [
      { email: 'synthetic-pending@vt.edu', full_name: null, status: 'invited' },
      { email: 'synthetic-student@vt.edu', full_name: 'Fixture student', status: 'active' },
    ])
  })

  it('returns a stable 32-hex revision', async () => {
    const [a, b] = [await read(), await read()]
    assert.match(a.revision, /^[0-9a-f]{32}$/)
    assert.equal(a.revision, b.revision)
  })

  it('rejects callers in Roles §3 order', async () => {
    for (const [caller, examId, code] of [
      [actor.inactive, exam.roster, 'PT401'], [actor.missing, exam.roster, 'PT401'],
      [actor.instructor, exam.missing, 'PT404'],
      [actor.student, exam.roster, 'PT403'], [actor.ta, exam.roster, 'PT403'],
      [actor.foreignInstructor, exam.roster, 'PT403'], [actor.adminOutside, exam.roster, 'PT403'],
    ]) await expectSqlState(code, () => read(examId, caller))
  })

  it('reports only confirmed accounts, case-insensitively', async () => {
    const { rows } = await db.query('SELECT * FROM public.viva_verified_accounts($1::text[])',
      [['synthetic-verifiednew@vt.edu', 'synthetic-mixedcase@vt.edu', 'synthetic-unverified@vt.edu']])
    assert.deepEqual(rows.map(r => r.email).sort(), ['synthetic-mixedcase@vt.edu', 'synthetic-verifiednew@vt.edu'])
    assert.equal(rows.find(r => r.email === 'synthetic-mixedcase@vt.edu').user_id, actor.mixedCase)
  })

  it('scopes privileges: helper is DEFINER, RPCs INVOKER, service_role only', async () => {
    for (const [signature, definer] of Object.entries(ROSTER_FUNCTIONS)) {
      const { rows } = await db.query(`
        SELECT p.prosecdef, p.proconfig,
               has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
               has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
               has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
        FROM pg_proc p WHERE p.oid = $1::regprocedure
      `, [signature])
      assert.equal(rows.length, 1, signature)
      const p = rows[0]
      assert.equal(p.prosecdef, definer, signature)
      assert.ok(p.proconfig.includes('search_path=""'), signature)
      assert.equal(p.service_execute, true, signature)
      assert.equal(p.anon_execute, false, signature)
      assert.equal(p.authenticated_execute, false, signature)
    }
  })

  it('revokes each roster function right after creating it', async () => {
    // viva_schema.sql is applied without a wrapping transaction; a failure between
    // CREATE and REVOKE must not leave a function executable by authenticated.
    const schema = await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8')
    for (const name of ['viva_verified_accounts', 'viva_roster_read', 'viva_roster_write']) {
      const created = schema.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`)
      const next = schema.indexOf('CREATE OR REPLACE FUNCTION', created + 1)
      const revoked = schema.indexOf(`REVOKE EXECUTE ON FUNCTION public.${name}(`)
      assert.ok(created > 0 && revoked > created, name)
      assert.ok(next === -1 || revoked < next, `${name}: REVOKE must precede the next CREATE`)
    }
  })

  it('locks the exam row in the write function', async () => {
    const { rows } = await db.query("SELECT pg_get_functiondef('public.viva_roster_write(bigint,uuid,text[],text[],text)'::regprocedure) AS d")
    assert.match(rows[0].d, /FOR\s+UPDATE/i)
  })
})

describe('roster upload', () => {
  it('adds a verified account and enrolls it as a student', async () => {
    const r = await write(['synthetic-verifiednew@vt.edu'])
    assert.deepEqual(counts(r), { added: 1, invited: 0, removed: 0, skipped: 0 })
    assert.deepEqual(r.rejected, [])
    assert.deepEqual(r.roster.find(e => e.email === 'synthetic-verifiednew@vt.edu'),
      { email: 'synthetic-verifiednew@vt.edu', full_name: 'Fixture verifiedNew', status: 'active' })
    const { rows } = await db.query('SELECT course_role FROM public.enrollments WHERE course_id = $1::bigint AND user_id = $2::uuid', [course.own, actor.verifiedNew])
    assert.deepEqual(rows, [{ course_role: 'student' }])
  })

  it('re-activates a removed assignment', async () => {
    const r = await write(['synthetic-removed@vt.edu'])
    assert.deepEqual(counts(r), { added: 1, invited: 0, removed: 0, skipped: 0 })
    assert.equal(r.roster.find(e => e.email === 'synthetic-removed@vt.edu').status, 'active')
  })

  it('skips an already active student', async () => {
    const before = await snapshot()
    const r = await write(['synthetic-student@vt.edu'])
    assert.deepEqual(counts(r), { added: 0, invited: 0, removed: 0, skipped: 1 })
    assert.deepEqual(await snapshot(), before)
  })

  it('invites an unverified signup instead of adding it', async () => {
    const r = await write(['synthetic-unverified@vt.edu'])
    assert.deepEqual(counts(r), { added: 0, invited: 1, removed: 0, skipped: 0 })
    assert.deepEqual(r.roster.find(e => e.email === 'synthetic-unverified@vt.edu'),
      { email: 'synthetic-unverified@vt.edu', full_name: null, status: 'invited' })
    const { rows } = await db.query('SELECT 1 FROM public.exam_assignments WHERE student_id = $1::uuid', [actor.unverified])
    assert.equal(rows.length, 0)
  })

  it('invites an email with no account; repeat skips', async () => {
    assert.deepEqual(counts(await write(['synthetic-nobody@vt.edu'])), { added: 0, invited: 1, removed: 0, skipped: 0 })
    assert.deepEqual(counts(await write(['synthetic-nobody@vt.edu'])), { added: 0, invited: 0, removed: 0, skipped: 1 })
  })

  it('re-invites after a cancelled invite', async () => {
    await db.query("UPDATE public.roster_invites SET status = 'cancelled' WHERE email = 'synthetic-pending@vt.edu'")
    const r = await write(['synthetic-pending@vt.edu'])
    assert.deepEqual(counts(r), { added: 0, invited: 1, removed: 0, skipped: 0 })
  })

  it('repairs a missed invite for a verified account', async () => {
    await db.query("INSERT INTO public.roster_invites (exam_id, email) VALUES ($1::bigint, 'synthetic-verifiednew@vt.edu')", [exam.roster])
    const r = await write(['synthetic-verifiednew@vt.edu'])
    assert.deepEqual(counts(r), { added: 1, invited: 0, removed: 0, skipped: 0 })
    assert.deepEqual(r.roster.filter(e => e.email === 'synthetic-verifiednew@vt.edu').map(e => e.status), ['active'])
    const { rows } = await db.query("SELECT status, claimed_by FROM public.roster_invites WHERE email = 'synthetic-verifiednew@vt.edu'")
    assert.deepEqual(rows, [{ status: 'claimed', claimed_by: actor.verifiedNew }])
  })

  it('matches a mixed-case stored email', async () => {
    const r = await write(['synthetic-mixedcase@vt.edu'])
    assert.deepEqual(counts(r), { added: 1, invited: 0, removed: 0, skipped: 0 })
    assert.equal(r.roster.find(e => e.email === 'synthetic-mixedcase@vt.edu').status, 'active')
  })

  it('adds a deactivated verified account', async () => {
    assert.deepEqual(counts(await write(['synthetic-deactivated@vt.edu'])), { added: 1, invited: 0, removed: 0, skipped: 0 })
  })

  it('saves valid entries and lists rejected ones; repeat changes nothing', async () => {
    const entries = [' SYNTHETIC-VERIFIEDNEW@VT.EDU ', 'synthetic-verifiednew@vt.edu', 'not-an-email', 'synthetic-unverified@vt.edu']
    const rejected = [{ index: 1, code: 'duplicate_email' }, { index: 2, code: 'invalid_email' }]
    const r = await write(entries)
    assert.deepEqual(r.rejected, rejected)
    assert.deepEqual(counts(r), { added: 1, invited: 1, removed: 0, skipped: 0 })
    assert.equal(r.roster.find(e => e.email === 'synthetic-verifiednew@vt.edu').status, 'active')
    assert.equal(r.roster.find(e => e.email === 'synthetic-unverified@vt.edu').status, 'invited')
    const before = await snapshot()
    const again = await write(entries)
    assert.deepEqual(again.rejected, rejected)
    assert.deepEqual(counts(again), { added: 0, invited: 0, removed: 0, skipped: 2 })
    assert.deepEqual(await snapshot(), before)
  })

  it('rejects bad emails and accepts 255 characters', async () => {
    const before = await snapshot()
    const rev = (await read()).revision
    const r = await write(['', '   ', 'a b@vt.edu', 'x@gmail.com', `${'a'.repeat(249)}@vt.edu`])
    assert.deepEqual(r.rejected, [0, 1, 2, 3, 4].map(index => ({ index, code: 'invalid_email' })))
    assert.deepEqual(counts(r), { added: 0, invited: 0, removed: 0, skipped: 0 })
    assert.equal(r.revision, rev)
    assert.deepEqual(await snapshot(), before)
    assert.deepEqual(counts(await write([`${'a'.repeat(248)}@vt.edu`])), { added: 0, invited: 1, removed: 0, skipped: 0 })
  })

  it('trims tabs and line endings like spaces', async () => {
    assert.deepEqual(counts(await write(['synthetic-verifiednew@vt.edu\r', '\tsynthetic-nobody@vt.edu\n'])),
      { added: 1, invited: 1, removed: 0, skipped: 0 })
    assert.deepEqual(counts(await write([], ['synthetic-student@vt.edu\r\n'])), { added: 0, invited: 0, removed: 1, skipped: 0 })
  })

  it('rejects course staff', async () => {
    const r = await write(['synthetic-ta@vt.edu', 'synthetic-verifiednew@vt.edu', 'synthetic-instructor@vt.edu'])
    assert.deepEqual(r.rejected, [{ index: 0, code: 'ineligible_student' }, { index: 2, code: 'ineligible_student' }])
    assert.equal(r.added, 1)
  })

  it('applies one code per entry', async () => {
    assert.deepEqual((await write(['bad', 'bad'])).rejected, [{ index: 0, code: 'invalid_email' }, { index: 1, code: 'invalid_email' }])
  })

  it('writes neither side of an email in both lists without a revision', async () => {
    const before = await snapshot()
    const r = await write(['synthetic-student@vt.edu'], ['SYNTHETIC-STUDENT@vt.edu'])
    assert.deepEqual(r.rejected, [{ index: 0, code: 'conflicting_entry' }, { index: 1, code: 'conflicting_entry' }])
    assert.deepEqual(counts(r), { added: 0, invited: 0, removed: 0, skipped: 0 })
    assert.deepEqual(await snapshot(), before)
  })

  it('rejects unauthorized writers on first and repeated requests', async () => {
    const before = await snapshot()
    for (const [caller, examId, code] of [
      [actor.inactive, exam.roster, 'PT401'], [actor.missing, exam.roster, 'PT401'],
      [actor.instructor, exam.missing, 'PT404'],
      [actor.student, exam.roster, 'PT403'], [actor.ta, exam.roster, 'PT403'],
      [actor.foreignInstructor, exam.roster, 'PT403'], [actor.adminOutside, exam.roster, 'PT403'],
    ]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        await expectSqlState(code, () => write(['synthetic-student@vt.edu'], [], null, caller, examId))
      }
    }
    assert.deepEqual(await snapshot(), before)
  })
})

describe('roster update', () => {
  it('removes an active student without deleting the row', async () => {
    const r = await write([], ['synthetic-student@vt.edu'])
    assert.deepEqual(counts(r), { added: 0, invited: 0, removed: 1, skipped: 0 })
    assert.equal(r.roster.some(e => e.email === 'synthetic-student@vt.edu'), false)
    const { rows } = await db.query('SELECT status FROM public.exam_assignments WHERE exam_id = $1::bigint AND student_id = $2::uuid', [exam.roster, actor.student])
    assert.deepEqual(rows, [{ status: 'removed' }])
  })

  it('cancels a pending invite', async () => {
    const r = await write([], ['synthetic-pending@vt.edu'])
    assert.deepEqual(counts(r), { added: 0, invited: 0, removed: 1, skipped: 0 })
    const { rows } = await db.query("SELECT status FROM public.roster_invites WHERE email = 'synthetic-pending@vt.edu'")
    assert.deepEqual(rows, [{ status: 'cancelled' }])
  })

  it('skips emails not on the roster, including already removed', async () => {
    const rev = (await read()).revision
    const r = await write([], ['synthetic-nobody@vt.edu', 'synthetic-removed@vt.edu'])
    assert.deepEqual([r.removed, r.skipped], [0, 2])
    assert.equal(r.revision, rev)
  })

  it('flags an email in both lists on both entries', async () => {
    assert.deepEqual(await write(['synthetic-verifiednew@vt.edu'], ['SYNTHETIC-VERIFIEDNEW@vt.edu'], (await read()).revision),
      { errors: [{ index: 0, code: 'conflicting_entry' }, { index: 1, code: 'conflicting_entry' }] })
  })

  it('checks remove entries for invalid and duplicate emails', async () => {
    assert.deepEqual(await write([], ['bad', 'synthetic-student@vt.edu', 'synthetic-student@vt.edu'], (await read()).revision),
      { errors: [{ index: 0, code: 'invalid_email' }, { index: 2, code: 'duplicate_email' }] })
  })

  it('keeps PUT all-or-nothing', async () => {
    const before = await snapshot()
    assert.deepEqual(await write(['bad', 'synthetic-verifiednew@vt.edu'], [], (await read()).revision),
      { errors: [{ index: 0, code: 'invalid_email' }] })
    assert.deepEqual(await snapshot(), before)
  })

  it('rejects a stale revision with no writes', async () => {
    const before = await snapshot()
    await expectSqlState('PT409', () => write(['synthetic-verifiednew@vt.edu'], [], 'stale'))
    assert.deepEqual(await snapshot(), before)
  })

  it('accepts the current revision and returns a new one', async () => {
    const rev = (await read()).revision
    const r = await write(['synthetic-verifiednew@vt.edu'], [], rev)
    assert.equal(r.added, 1)
    assert.notEqual(r.revision, rev)
  })

  it('keeps the revision when nothing changes', async () => {
    const rev = (await read()).revision
    assert.equal((await write(['synthetic-student@vt.edu'], [], rev)).revision, rev)
  })
})
