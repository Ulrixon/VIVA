// Task 13.6: eval/ai_grading/export.sql runs on the current schema and exports
// the rows eval/ai_grading/agreement.py reads. Synthetic data only.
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
const actor = { instructor: uid(1), ta: uid(3), second: uid(9), studentA: uid(11), studentB: uid(12), studentC: uid(13) }
const course = '9007199254740993'
const exam = { main: '9223372036854775700', other: '9223372036854775701' }
const ids = {}
let nextSubmission = 5000

// The columns agreement.py reads (eval/ai_grading/test_agreement.py HEADER).
const COLUMNS = ['exam_id', 'exam_title', 'submission_id', 'criterion_id', 'criterion_position', 'criterion_name', 'max_points',
  'ai_status', 'ai_points', 'ai_model', 'ai_prompt_version', 'ai_first_at', 'grader', 'is_second_grader', 'hand_points',
  'decision', 'hand_updated_at']

async function exportRows(examIds) {
  const sql = await readFile(new URL('../../eval/ai_grading/export.sql', import.meta.url), 'utf8')
  const marker = 'select array[17]::bigint[] as exam_ids'
  assert.ok(sql.includes(marker), 'export.sql keeps its editable exam ID list')
  const { rows, fields } = await db.query(sql.replace(marker, `select array[${examIds.join(', ')}]::bigint[] as exam_ids`))
  return { rows, columns: fields.map(field => field.name) }
}

async function addSubmission(examId, studentId, isActive = true) {
  const id = String(nextSubmission++)
  await db.query(
    `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, status, is_active)
     OVERRIDING SYSTEM VALUE VALUES ($1::bigint, $2::bigint, $3::uuid, $4, 'ready_for_grading', $5)`,
    [id, examId, studentId, `synthetic/videos/${id}.webm`, isActive],
  )
  return id
}

async function addCriterion(examId, position, maxPoints, name) {
  const { rows } = await db.query(
    'INSERT INTO public.rubric_criteria (exam_id, position, name, max_points) VALUES ($1::bigint, $2, $3, $4) RETURNING id::text AS id',
    [examId, position, name, maxPoints],
  )
  return rows[0].id
}

async function suggest(submissionId, criterionId, status, points, createdAt) {
  const { rows } = await db.query(
    `INSERT INTO public.ai_suggestions (submission_id, criterion_id, suggested_points, rationale, status, model_name, prompt_version, created_at)
     VALUES ($1::bigint, $2::bigint, $3, 'Synthetic rationale', $4, 'gpt-oss-120b', '13.1-v2', $5::timestamptz) RETURNING id::text AS id`,
    [submissionId, criterionId, points, status, createdAt],
  )
  return rows[0].id
}

async function score(submissionId, criterionId, grader, points, decision, updatedAt, suggestionId = null) {
  await db.query(
    `INSERT INTO public.criterion_scores (submission_id, criterion_id, grader_id, points, decision, comment, ai_suggestion_id, created_at, updated_at)
     VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, 'Synthetic comment', $6::bigint, $7::timestamptz, $7::timestamptz)`,
    [submissionId, criterionId, grader, points, decision, suggestionId, updatedAt],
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
  await db.exec(await readFile(new URL('../viva_schema.sql', import.meta.url), 'utf8'))
  for (const [name, id] of Object.entries(actor)) {
    await db.query('INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1::uuid, $2, $3::jsonb)',
      [id, `synthetic-${name.toLowerCase()}@vt.edu`, JSON.stringify({ full_name: `Fixture ${name}` })])
  }
  await db.query(
    `INSERT INTO public.courses (id, code, title, term, created_by) OVERRIDING SYSTEM VALUE
     VALUES ($1::bigint, 'SYN1', 'Synthetic course', 'Synthetic 2026', $2::uuid)`, [course, actor.instructor])
  for (const [name, id] of Object.entries(exam)) {
    await db.query(
      `INSERT INTO public.exams (id, course_id, title, is_published, created_by) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3, true, $4::uuid)`, [id, course, `Synthetic ${name} exam`, actor.instructor])
  }
  for (const student of [actor.studentA, actor.studentB, actor.studentC]) {
    await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [exam.main, student, 'active'])
  }
  await db.query('INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, $3)', [exam.other, actor.studentA, 'active'])

  ids.content = await addCriterion(exam.main, 1, 10, 'Content')
  ids.delivery = await addCriterion(exam.main, 2, 5, 'Delivery')
  const otherCriterion = await addCriterion(exam.other, 1, 4, 'Other')

  // A: two AI runs on content; the TA accepted the first, the second grader scored blind.
  ids.a = await addSubmission(exam.main, actor.studentA)
  const first = await suggest(ids.a, ids.content, 'supported', 8, '2026-11-20T10:00:00Z')
  await suggest(ids.a, ids.content, 'supported', 7, '2026-11-21T10:00:00Z')
  await score(ids.a, ids.content, actor.ta, 8, 'accepted', '2026-11-22T10:00:00Z', first)
  await score(ids.a, ids.content, actor.second, 6, 'overridden', '2026-11-19T10:00:00Z')
  // Delivery: AI could not support a score, and nobody scored it.
  await suggest(ids.a, ids.delivery, 'unsupported', null, '2026-11-20T10:00:00Z')
  // B: hand score only, no AI.
  ids.b = await addSubmission(exam.main, actor.studentB)
  await score(ids.b, ids.content, actor.second, 9, 'overridden', '2026-11-22T10:00:00Z')
  // C: nothing scored. Old: an inactive attempt. Other exam: not exported.
  await addSubmission(exam.main, actor.studentC)
  const old = await addSubmission(exam.main, actor.studentB, false)
  await suggest(old, ids.content, 'supported', 1, '2026-11-20T10:00:00Z')
  const other = await addSubmission(exam.other, actor.studentA)
  await suggest(other, otherCriterion, 'supported', 2, '2026-11-20T10:00:00Z')
})

describe('AI grading export (task 13.6)', () => {
  it('exports the columns agreement.py reads', async () => {
    const { columns } = await exportRows([exam.main])
    assert.deepEqual(columns, COLUMNS)
  })

  it('exports one row per submission, criterion and grader, with no names or comments', async () => {
    const { rows } = await exportRows([exam.main])
    const compact = rows.map(row => [row.submission_id, row.criterion_name, row.grader, row.ai_status, row.ai_points, row.hand_points, row.decision])
    assert.deepEqual(compact.map(row => row.map(value => value === null ? null : String(value))), [
      [ids.a, 'Content', 'grader_1', 'supported', '8.00', '8.00', 'accepted'],
      [ids.a, 'Content', 'grader_2', 'supported', '7.00', '6.00', 'overridden'],
      [ids.a, 'Delivery', null, 'unsupported', null, null, null],
      [ids.b, 'Content', 'grader_2', null, null, '9.00', 'overridden'],
    ])
    const text = JSON.stringify(rows, (_, value) => typeof value === 'bigint' ? String(value) : value)
    for (const hidden of ['synthetic-', 'Fixture', 'Synthetic comment', 'Synthetic rationale', actor.ta, actor.second]) {
      assert.ok(!text.includes(hidden), `export leaks ${hidden}`)
    }
  })

  it('keeps the first AI time for the blind check and sortable UTC times', async () => {
    const { rows } = await exportRows([exam.main])
    assert.equal(rows[1].ai_first_at, '2026-11-20T10:00:00.000000Z')
    assert.equal(rows[1].hand_updated_at, '2026-11-19T10:00:00.000000Z')
    assert.ok(rows[1].hand_updated_at < rows[1].ai_first_at)
    assert.equal(rows[0].ai_model, 'gpt-oss-120b')
    assert.equal(rows[0].ai_prompt_version, '13.1-v2')
  })

  it('exports several exams and skips unlisted ones', async () => {
    const { rows } = await exportRows([exam.main, exam.other])
    assert.deepEqual([...new Set(rows.map(row => String(row.exam_id)))], [exam.main, exam.other])
    assert.equal((await exportRows(['42'])).rows.length, 0)
  })
})
