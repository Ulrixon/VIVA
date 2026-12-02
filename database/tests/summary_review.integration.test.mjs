/**
 * Draft-summary review (task 19.3, tests for task 19.4) in real PostgreSQL/WASM:
 * viva_summary_review and grading_summary_drafts.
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
  taMain: uid(3),
  taOther: uid(4),
  taSecond: uid(5),
  foreignInstructor: uid(6),
  inactive: uid(8),
  student: uid(11),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { open: '9223372036854775600', approved: '9223372036854775601' }
const submission = { a: '5001', old: '5002', approved: '5003', missing: '5999' }
const FUNCTION = 'public.viva_summary_review(uuid, bigint, text, bigint, text, text)'

async function call(sql, params) {
  const { rows } = await db.query(sql, params)
  return rows[0].result
}
const review = (caller, submissionId = submission.a, action = 'read', draftId = null, text = null, expected = null) =>
  call('SELECT public.viva_summary_review($1::uuid, $2::bigint, $3, $4::bigint, $5, $6) AS result',
    [caller, submissionId, action, draftId, text, expected])
const read = (caller = actor.instructor, submissionId = submission.a) => review(caller, submissionId)
const accept = (draftId, text, expected = null, caller = actor.instructor, submissionId = submission.a) =>
  review(caller, submissionId, 'accept', draftId, text, expected)
const discard = (draftId, caller = actor.instructor, submissionId = submission.a) =>
  review(caller, submissionId, 'discard', draftId)
const draft = (text = 'Clear answer on stacks; give a second example next time.', submissionId = submission.a) =>
  call('INSERT INTO public.grading_summary_drafts (submission_id, original_text) VALUES ($1::bigint, $2) RETURNING id::text AS result', [submissionId, text])
const comment = (submissionId = submission.a) =>
  call('SELECT final_comment AS result FROM public.submissions WHERE id = $1::bigint', [submissionId])

async function expectSqlState(code, action, message) {
  await db.exec('SAVEPOINT expected_error')
  try {
    await assert.rejects(action, error => {
      assert.equal(error.code, code)
      if (message) assert.equal(error.message, message)
      return true
    })
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
  }
}

async function audit() {
  const { rows } = await db.query(
    "SELECT actor_user_id, target_type, target_id, submission_id::text, new_value FROM public.audit_logs WHERE action = 'summary.reviewed' ORDER BY id")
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
  await db.exec(await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8'))
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `)
  for (const [name, id] of Object.entries(actor)) {
    if (name === 'missing') continue
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1::uuid, $2)', [id, `synthetic-${name.toLowerCase()}@vt.edu`])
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
       VALUES ($1::bigint, $2::bigint, 'Synthetic exam', true, $3::uuid)`, [id, course.own, actor.instructor])
  }
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taMain', 'ta'], ['taOther', 'ta'],
    ['taSecond', 'ta'], ['student', 'student']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  for (const examId of Object.values(exam)) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, actor.student])
  }
  for (const [id, examId, active] of [[submission.old, exam.open, false], [submission.a, exam.open, true], [submission.approved, exam.approved, true]]) {
    await db.query(
      `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`, [id, examId, actor.student, `synthetic/videos/${id}.webm`, active])
  }
  for (const [grader, second] of [[actor.taMain, false], [actor.taSecond, true]]) {
    await db.query('INSERT INTO public.submission_graders (submission_id, grader_id, is_second_grader) VALUES ($1::bigint, $2::uuid, $3)', [submission.a, grader, second])
  }
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('summary review: privileges', () => {
  it('is executable by service_role only', async () => {
    const { rows } = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [FUNCTION])
    assert.deepEqual(rows[0], { anon: false, authenticated: false, service: true })
  })

  it('browsers cannot read or write drafts directly', async () => {
    const { rows } = await db.query(
      `SELECT has_table_privilege('anon', 'public.grading_summary_drafts', 'SELECT') AS anon,
              has_table_privilege('authenticated', 'public.grading_summary_drafts', 'SELECT') AS authenticated,
              has_table_privilege('authenticated', 'public.grading_summary_drafts', 'INSERT') AS authenticated_insert,
              (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.grading_summary_drafts'::regclass) AS rls`)
    assert.deepEqual(rows[0], { anon: false, authenticated: false, authenticated_insert: false, rls: true })
  })
})

describe('summary review: read', () => {
  it('shows nothing before a draft exists', async () => {
    assert.deepEqual(await read(), { submission_id: submission.a, saved_comment: null, locked: false, decision: null, draft: null })
  })

  it('shows only the newest draft', async () => {
    await draft('First draft.')
    const newest = await draft('Second draft.')
    assert.deepEqual((await read()).draft, { id: newest, text: 'Second draft.' })
  })

  it('lets the main TA read, and hides a decided draft', async () => {
    const id = await draft()
    assert.equal((await read(actor.taMain)).draft.id, id)
    await discard(id)
    const after = await read(actor.taMain)
    assert.deepEqual([after.draft, after.decision], [null, 'Discarded'])
  })

  it('hides the draft once grades are approved', async () => {
    await draft('Synthetic draft.', submission.approved)
    const result = await read(actor.instructor, submission.approved)
    assert.deepEqual([result.locked, result.draft], [true, null])
  })
})

describe('summary review: decisions', () => {
  it('accepts the draft unchanged as the exact saved comment, and audits it', async () => {
    const text = ' "Clear" answer.\nGive a second example. '
    const id = await draft(text)
    const result = await accept(id, text)
    assert.deepEqual(result, { submission_id: submission.a, saved_comment: text, locked: false, decision: 'Accepted', draft: null })
    assert.equal(await comment(), text)
    assert.deepEqual(await audit(), [{
      actor_user_id: actor.instructor, target_type: 'grading_summary_draft', target_id: id, submission_id: submission.a,
      new_value: { decision: 'Accepted' },
    }])
  })

  it('records an edited acceptance as Accepted with edits', async () => {
    const id = await draft('Good answer.')
    const result = await accept(id, 'Good answer. Cite the undo example.', null, actor.taMain)
    assert.deepEqual([result.decision, result.saved_comment], ['Accepted with edits', 'Good answer. Cite the undo example.'])
    assert.equal((await audit())[0].actor_user_id, actor.taMain)
  })

  it('discards without touching the saved comment', async () => {
    await db.query("UPDATE public.submissions SET final_comment = 'Earlier comment.' WHERE id = $1::bigint", [submission.a])
    const id = await draft()
    const result = await discard(id)
    assert.deepEqual([result.decision, result.saved_comment], ['Discarded', 'Earlier comment.'])
    assert.equal(await comment(), 'Earlier comment.')
    assert.deepEqual((await audit()).map(row => row.new_value), [{ decision: 'Discarded' }])
  })
})

// Task 19.4: a draft is decided once. A second click, a second tab or a newer draft must not
// overwrite the first decision or another grader's saved comment.
describe('summary review: duplicate and stale decisions (task 19.4)', () => {
  it('decides a draft only once', async () => {
    const id = await draft('Draft text.')
    await accept(id, 'Draft text.')
    await expectSqlState('PT409', () => accept(id, 'Draft text.', 'Draft text.'), 'Draft unavailable for review')
    await expectSqlState('PT409', () => discard(id), 'Draft unavailable for review')
    assert.equal((await audit()).length, 1)
    assert.equal(await comment(), 'Draft text.')
  })

  it('refuses an older draft once a newer one exists', async () => {
    const older = await draft('Older.')
    await draft('Newer.')
    await expectSqlState('PT409', () => accept(older, 'Older.'), 'Draft unavailable for review')
    await expectSqlState('PT409', () => discard(older), 'Draft unavailable for review')
  })

  it('refuses to accept over a comment someone else saved meanwhile', async () => {
    const id = await draft()
    await db.query("UPDATE public.submissions SET final_comment = 'Saved in another tab.' WHERE id = $1::bigint", [submission.a])
    await expectSqlState('PT409', () => accept(id, 'Mine.', null), 'Saved comment changed')
    assert.equal((await accept(id, 'Mine.', 'Saved in another tab.')).decision, 'Accepted with edits')
  })

  it('refuses every decision once grades are approved', async () => {
    const id = await draft('Synthetic draft.', submission.approved)
    await expectSqlState('PT409', () => accept(id, 'Synthetic draft.', null, actor.instructor, submission.approved), 'Draft unavailable for review')
    await expectSqlState('PT409', () => discard(id, actor.instructor, submission.approved), 'Draft unavailable for review')
  })

  it('refuses a decision when there is no draft', async () => {
    await expectSqlState('PT409', () => discard(null), 'Draft unavailable for review')
  })
})

describe('summary review: refusals', () => {
  it('refuses students, unassigned TAs, second graders and other courses', async () => {
    const id = await draft()
    for (const caller of [actor.student, actor.taOther, actor.taSecond, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => read(caller), 'Summary review is not permitted')
      await expectSqlState('PT403', () => accept(id, 'x', null, caller), 'Summary review is not permitted')
    }
  })

  it('refuses a replaced submission', async () => {
    await expectSqlState('PT403', () => read(actor.instructor, submission.old))
  })

  it('maps account, missing-submission and input errors', async () => {
    const id = await draft()
    await expectSqlState('PT401', () => read(actor.inactive), 'Inactive account')
    await expectSqlState('PT401', () => read(actor.missing))
    await expectSqlState('PT404', () => read(actor.instructor, submission.missing), 'Submission unavailable')
    for (const action of ['approve', null]) {
      await expectSqlState('PT422', () => review(actor.instructor, submission.a, action, id), 'Invalid decision')
    }
    for (const text of [null, '', '   ', 'x'.repeat(4001)]) {
      await expectSqlState('PT422', () => accept(id, text), 'Invalid comment')
    }
  })

  it('saves nothing when it refuses', async () => {
    const id = await draft()
    await expectSqlState('PT422', () => accept(id, ''))
    await expectSqlState('PT403', () => discard(id, actor.taSecond))
    assert.deepEqual(await audit(), [])
    assert.equal(await comment(), null)
    assert.equal((await read()).draft.id, id)
  })

  it('drafts must hold text of at most 4000 characters', async () => {
    for (const text of ['', '  ', 'x'.repeat(4001)]) {
      await expectSqlState('23514', () => draft(text))
    }
  })
})
