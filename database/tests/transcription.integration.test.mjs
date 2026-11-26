/**
 * Transcription jobs (section 22, tasks 10.1-10.5) and speaker swap
 * (section 23, task 10.5) and transcript read (section 24, 10.3 demo) in
 * real PostgreSQL/WASM.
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
  taGrader: uid(3),
  taOther: uid(4),
  taBySubmission: uid(5),
  foreignInstructor: uid(6),
  inactive: uid(8),
  studentA: uid(11),
  studentB: uid(12),
  studentC: uid(13),
  studentRemoved: uid(15),
  missing: uid(99),
}
const course = { own: '9007199254740993', foreign: '9007199254740994' }
const exam = { open: '9223372036854775400', approved: '9223372036854775401', other: '9223372036854775402' }
// Uploaded oldest first: b, then a, then c.
const submission = { a: '5001', b: '5002', c: '5003', aOld: '5004', removed: '5005', approved: '5006', missing: '5999' }

// The examiner (SPEAKER_01) asks briefly; the student (SPEAKER_00) answers at length.
const SEGMENTS = [
  { segment_no: 1, start_ms: 0, end_ms: 4000, raw_speaker: 'SPEAKER_01', text: 'Tell me about stacks.' },
  { segment_no: 2, start_ms: 4000, end_ms: 30000, raw_speaker: 'SPEAKER_00', text: 'A stack is last in, first out.' },
  { segment_no: 3, start_ms: 30000, end_ms: 33000, raw_speaker: 'SPEAKER_01', text: 'And a queue?' },
  { segment_no: 4, start_ms: 33000, end_ms: 50000, raw_speaker: 'SPEAKER_00', text: 'First in, first out.' },
  { segment_no: 5, start_ms: 50000, end_ms: 51000, raw_speaker: 'SPEAKER_02', text: 'Door closes.' },
]

async function one(sql, values = []) {
  const { rows } = await db.query(sql, values)
  return rows[0]
}

const claim = (lease = null) => db.query(
  lease === null ? 'SELECT * FROM public.viva_transcription_claim()' : 'SELECT * FROM public.viva_transcription_claim($1::integer)',
  lease === null ? [] : [lease],
  // PostgREST sends bigint as a JSON number; the API's repository turns it into a string.
).then(({ rows }) => rows.map(row => ({ ...row, submission_id: String(row.submission_id) })))
// true = saved now, false = already saved. Not void: PostgREST answers void with a bodyless 204, which httpx on Workers cannot read.
const save = (id, segments = SEGMENTS, model = 'whisperx-large-v3') => one(
  'SELECT public.viva_transcript_save($1::bigint, $2, $3, $4::jsonb) AS saved',
  [id, model, segments.map?.(s => s.text).join(' ') ?? '', JSON.stringify(segments)],
).then(row => row.saved)
const fail = (id, reason = 'transcriber_failed') =>
  one('SELECT public.viva_transcription_fail($1::bigint, $2) AS result', [id, reason]).then(row => row.result)
const read = (id, caller = actor.instructor) =>
  one('SELECT public.viva_transcript_read($1::uuid, $2::bigint) AS result', [caller, id]).then(row => row.result)
const swap = (id, swapped, caller = actor.instructor) =>
  one('SELECT public.viva_speakers_swap($1::uuid, $2::bigint, $3) AS result', [caller, id, swapped]).then(row => row.result)

async function state(id) {
  return one(
    `SELECT s.status, s.error_message, s.duration_ms, t.attempts, t.claimed_at IS NOT NULL AS claimed, t.speakers_swapped
     FROM public.submissions AS s LEFT JOIN public.transcripts AS t ON t.submission_id = s.id WHERE s.id = $1::bigint`, [id])
}

async function speakers(id) {
  const { rows } = await db.query('SELECT segment_no, speaker FROM public.transcript_segments WHERE submission_id = $1::bigint ORDER BY segment_no', [id])
  return rows.map(row => row.speaker)
}

// Moves a claim's lease into the past, as if the worker died long ago.
const expireLease = id => db.query("UPDATE public.transcripts SET claimed_at = now() - interval '3 hours' WHERE submission_id = $1::bigint", [id])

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
  // Sections 21 and 22 are applied on their own to databases built from an
  // earlier schema, so rerunning them must stay safe.
  const section21 = schema.indexOf('-- 22. SERVER-ONLY TRANSCRIPTION JOBS')
  assert.ok(section21 > 0)
  await db.exec(schema.slice(section21))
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
  for (const [name, role] of [['instructor', 'instructor'], ['inactive', 'instructor'], ['taGrader', 'ta'], ['taOther', 'ta'], ['taBySubmission', 'ta']]) {
    await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.own, actor[name], role])
  }
  await db.query('INSERT INTO public.enrollments (course_id, user_id, course_role) VALUES ($1::bigint, $2::uuid, $3)', [course.foreign, actor.foreignInstructor, 'instructor'])
  await db.query('INSERT INTO public.exam_graders (exam_id, grader_id) VALUES ($1::bigint, $2::uuid), ($3::bigint, $4::uuid)',
    [exam.open, actor.taGrader, exam.other, actor.taOther])
  for (const [examId, student] of [[exam.open, actor.studentA], [exam.open, actor.studentB], [exam.open, actor.studentC],
    [exam.open, actor.studentRemoved], [exam.approved, actor.studentA]]) {
    await db.query("INSERT INTO public.exam_assignments (exam_id, student_id, status) VALUES ($1::bigint, $2::uuid, 'active')", [examId, student])
  }
  for (const [id, examId, student, active, at] of [
    [submission.b, exam.open, actor.studentB, true, '2026-11-01T09:00:00Z'],
    [submission.aOld, exam.open, actor.studentA, false, '2026-11-01T09:30:00Z'],
    [submission.a, exam.open, actor.studentA, true, '2026-11-01T10:00:00Z'],
    [submission.c, exam.open, actor.studentC, true, '2026-11-01T11:00:00Z'],
    [submission.removed, exam.open, actor.studentRemoved, true, '2026-11-01T12:00:00Z'],
    [submission.approved, exam.approved, actor.studentA, true, '2026-11-01T13:00:00Z'],
  ]) {
    await db.query(
      `INSERT INTO public.submissions (id, exam_id, student_id, video_r2_key, is_active, uploaded_at) OVERRIDING SYSTEM VALUE
       VALUES ($1::bigint, $2::bigint, $3::uuid, $4, $5, $6::timestamptz)`,
      [id, examId, student, `synthetic/videos/${id}.webm`, active, at],
    )
  }
  await db.query('INSERT INTO public.submission_graders (submission_id, grader_id) VALUES ($1::bigint, $2::uuid)', [submission.c, actor.taBySubmission])
  await db.query("UPDATE public.exam_assignments SET status = 'removed' WHERE student_id = $1::uuid", [actor.studentRemoved])
  await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.approved, actor.instructor])
})

beforeEach(async () => { await db.exec('BEGIN; SET LOCAL ROLE service_role') })
afterEach(async () => { await db.exec('ROLLBACK') })

describe('transcription functions: privileges', () => {
  it('are executable by service_role only', async () => {
    for (const signature of [
      'public.viva_transcription_claim(integer)',
      'public.viva_transcript_save(bigint, text, text, jsonb)',
      'public.viva_transcription_fail(bigint, text)',
      'public.viva_speakers_swap(uuid, bigint, boolean)',
      'public.viva_transcript_read(uuid, bigint)',
      'public.viva_transcript_annotated_read(uuid, bigint)',
      'public.viva_transcript_speakers_set(uuid, bigint, integer, text, bigint, text)',
      'public.viva_speaker_edit_lock(uuid, bigint)',
      'public.viva_speaker_summary(bigint)',
      'public.viva_transcript_is_grader(uuid, public.submissions, bigint)',
    ]) {
      const row = await one(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated,
                has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [signature])
      assert.deepEqual(row, { anon: false, authenticated: false, service: true }, signature)
    }
  })
})

describe('claim', () => {
  it('claims the oldest active waiting submission and marks it transcribing', async () => {
    assert.deepEqual(await claim(), [{ submission_id: submission.b, video_r2_key: `synthetic/videos/${submission.b}.webm` }])
    assert.deepEqual(await state(submission.b), {
      status: 'transcribing', error_message: null, duration_ms: null, attempts: 1, claimed: true, speakers_swapped: false,
    })
    const audit = await one("SELECT new_value FROM public.audit_logs WHERE action = 'transcription.claimed'")
    assert.deepEqual(audit.new_value, { attempt: 1 })
  })

  it('never claims a job in progress twice, nor an older attempt', async () => {
    const claimed = []
    for (let n = 0; n < 6; n++) claimed.push(...(await claim()).map(row => row.submission_id))
    // The removed student's work is still transcribed: grading may resume if they are added back.
    assert.deepEqual(claimed, [submission.b, submission.a, submission.c, submission.removed, submission.approved])
  })

  it('claims a job again after its lease runs out, as attempt 2', async () => {
    await claim()
    await expireLease(submission.b)
    assert.equal((await claim())[0].submission_id, submission.b)
    assert.equal((await state(submission.b)).attempts, 2)
  })

  it('keeps a job whose lease has not run out', async () => {
    await claim()
    await db.query("UPDATE public.transcripts SET claimed_at = now() - interval '10 minutes' WHERE submission_id = $1::bigint", [submission.b])
    assert.equal((await claim(3600))[0].submission_id, submission.a)
    assert.equal((await claim(300))[0].submission_id, submission.b)
  })

  it('gives up on a job that died on its third attempt', async () => {
    for (let n = 0; n < 3; n++) {
      assert.equal((await claim())[0].submission_id, submission.b)
      await expireLease(submission.b)
    }
    assert.notEqual((await claim())[0].submission_id, submission.b)
    assert.deepEqual(await state(submission.b), {
      status: 'error', error_message: 'Transcription did not finish after 3 attempts', duration_ms: null,
      attempts: 3, claimed: true, speakers_swapped: false,
    })
    assert.equal((await one("SELECT count(*)::int AS n FROM public.audit_logs WHERE action = 'transcription.gave_up'")).n, 1)
  })
})

describe('fail and retry (task 10.4)', () => {
  it('returns a failed attempt to the queue, then sets error after the third', async () => {
    for (const attempt of [1, 2]) {
      assert.equal((await claim())[0].submission_id, submission.b)
      assert.deepEqual(await fail(submission.b, 'download_failed'), { status: 'uploaded', attempts: attempt })
    }
    assert.equal((await claim())[0].submission_id, submission.b)
    assert.deepEqual(await fail(submission.b, 'no_speech'), { status: 'error', attempts: 3 })
    assert.deepEqual(await state(submission.b), {
      status: 'error', error_message: 'No speech was found in the recording (3 attempts)', duration_ms: null,
      attempts: 3, claimed: false, speakers_swapped: false,
    })
    assert.equal((await claim())[0].submission_id, submission.a)
    const { rows } = await db.query("SELECT new_value FROM public.audit_logs WHERE action = 'transcription.failed' ORDER BY id")
    assert.deepEqual(rows.map(row => row.new_value), [
      { attempt: 1, reason: 'download_failed', status: 'uploaded' },
      { attempt: 2, reason: 'download_failed', status: 'uploaded' },
      { attempt: 3, reason: 'no_speech', status: 'error' },
    ])
  })

  it('ignores a late failure for a job that is no longer transcribing', async () => {
    await claim()
    await save(submission.b)
    assert.deepEqual(await fail(submission.b), { status: 'ready_for_grading', attempts: 1 })
    assert.equal((await state(submission.b)).status, 'ready_for_grading')
  })

  it('refuses an unknown reason, a missing submission and an older attempt', async () => {
    await expectSqlState('PT422', () => fail(submission.b, 'Traceback: secret detail'), 'Unknown failure reason')
    await expectSqlState('PT404', () => fail(submission.missing), 'Submission not found')
    await expectSqlState('PT409', () => fail(submission.aOld), 'Submission is not active')
  })
})

describe('save (tasks 10.3, 10.4, 10.5)', () => {
  it('stores the segments, maps speakers by speech time and sets ready_for_grading', async () => {
    await claim()
    await save(submission.b)
    assert.deepEqual(await speakers(submission.b), ['examiner', 'student', 'examiner', 'student', 'unknown'])
    assert.deepEqual(await state(submission.b), {
      status: 'ready_for_grading', error_message: null, duration_ms: 51000, attempts: 1, claimed: true, speakers_swapped: false,
    })
    const transcript = await one('SELECT speech_model, full_text, completed_at IS NOT NULL AS done FROM public.transcripts WHERE submission_id = $1::bigint', [submission.b])
    assert.deepEqual(transcript, { speech_model: 'whisperx-large-v3', full_text: SEGMENTS.map(s => s.text).join(' '), done: true })
  })

  it('maps a single speaker to the student', async () => {
    await claim()
    await save(submission.b, [{ segment_no: 1, start_ms: 0, end_ms: 9000, raw_speaker: 'SPEAKER_00', text: 'My answer.' }])
    assert.deepEqual(await speakers(submission.b), ['student'])
  })

  it('keeps the first saved transcript when a result is posted again', async () => {
    await claim()
    assert.equal(await save(submission.b), true)
    assert.equal(await save(submission.b, [{ segment_no: 1, start_ms: 0, end_ms: 10, raw_speaker: 'X', text: 'Other.' }], 'other-model'), false)
    assert.equal((await one('SELECT count(*)::int AS n FROM public.transcript_segments WHERE submission_id = $1::bigint', [submission.b])).n, 5)
    assert.equal((await one('SELECT speech_model FROM public.transcripts WHERE submission_id = $1::bigint', [submission.b])).speech_model, 'whisperx-large-v3')
  })

  it('accepts a late result after the job was given up', async () => {
    await claim()
    await db.query("UPDATE public.submissions SET status = 'error', error_message = 'x' WHERE id = $1::bigint", [submission.b])
    await save(submission.b)
    assert.equal((await state(submission.b)).status, 'ready_for_grading')
  })

  it('refuses a missing submission and an older attempt', async () => {
    await expectSqlState('PT404', () => save(submission.missing), 'Submission not found')
    await expectSqlState('PT409', () => save(submission.aOld), 'Submission is not active')
  })

  it('refuses malformed segments and saves nothing', async () => {
    const good = SEGMENTS[0]
    for (const segments of [
      [],
      [{ ...good, segment_no: 2 }],
      [{ ...good, start_ms: 'zero' }],
      [{ ...good, start_ms: -1 }],
      [{ ...good, end_ms: good.start_ms }],
      [{ ...good, end_ms: 1.5 }],
      [{ ...good, end_ms: 3000000000 }],
      [{ ...good, raw_speaker: 'SPEAKER_0001' }],
      [{ ...good, raw_speaker: 7 }],
      [{ ...good, text: '   ' }],
      [good, { ...good, segment_no: 3 }],
      { segment_no: 1 },
    ]) {
      await expectSqlState('PT422', () => save(submission.b, segments), 'Invalid transcript segments')
    }
    await expectSqlState('PT422', () => save(submission.b, SEGMENTS, ''), 'Invalid transcript segments')
    assert.equal((await one('SELECT count(*)::int AS n FROM public.transcript_segments')).n, 0)
    assert.equal((await state(submission.b)).status, 'uploaded')
  })
})

describe('speaker swap (task 10.5)', () => {
  beforeEach(async () => {
    for (const id of [submission.b, submission.a, submission.c, submission.removed, submission.approved]) {
      await save(id)
    }
  })

  it('swaps student and examiner, keeps unknown, and is not a toggle', async () => {
    const swapped = await swap(submission.b, true)
    assert.deepEqual(swapped, {
      submission_id: submission.b, speakers_swapped: true, speakers: [
        { raw_speaker: 'SPEAKER_00', speaker: 'examiner', speech_ms: 43000 },
        { raw_speaker: 'SPEAKER_01', speaker: 'student', speech_ms: 7000 },
        { raw_speaker: 'SPEAKER_02', speaker: 'unknown', speech_ms: 1000 },
      ],
    })
    assert.deepEqual(await swap(submission.b, true), swapped)
    assert.deepEqual(await speakers(submission.b), ['student', 'examiner', 'student', 'examiner', 'unknown'])
    assert.equal((await state(submission.b)).speakers_swapped, true)
    await swap(submission.b, false)
    assert.deepEqual(await speakers(submission.b), ['examiner', 'student', 'examiner', 'student', 'unknown'])
    const { rows } = await db.query("SELECT actor_user_id, old_value, new_value FROM public.audit_logs WHERE action = 'transcript.speakers_swapped' ORDER BY id")
    assert.deepEqual(rows, [
      { actor_user_id: actor.instructor, old_value: { speakers_swapped: false }, new_value: { speakers_swapped: true } },
      { actor_user_id: actor.instructor, old_value: { speakers_swapped: true }, new_value: { speakers_swapped: false } },
    ])
  })

  it('lets assigned TAs swap', async () => {
    assert.equal((await swap(submission.b, true, actor.taGrader)).speakers_swapped, true)
    assert.equal((await swap(submission.c, true, actor.taBySubmission)).speakers_swapped, true)
  })

  it('refuses callers who may not grade it', async () => {
    for (const [caller, id] of [[actor.studentB, submission.b], [actor.taOther, submission.b], [actor.taBySubmission, submission.b],
      [actor.foreignInstructor, submission.b], [actor.instructor, submission.removed]]) {
      await expectSqlState('PT403', () => swap(id, true, caller), 'Speaker swap is not permitted')
    }
    await expectSqlState('PT401', () => swap(submission.b, true, actor.inactive))
    await expectSqlState('PT401', () => swap(submission.b, true, actor.missing))
  })

  it('refuses before a transcript exists and after approval', async () => {
    await db.query('DELETE FROM public.transcript_segments WHERE submission_id = $1::bigint', [submission.a])
    await db.query('UPDATE public.transcripts SET completed_at = NULL WHERE submission_id = $1::bigint', [submission.a])
    await expectSqlState('PT409', () => swap(submission.a, true), 'Transcript is not ready')
    await expectSqlState('PT409', () => swap(submission.approved, true), 'Grades for this exam are approved')
    await expectSqlState('PT404', () => swap(submission.missing, true), 'Submission not found')
    await expectSqlState('PT422', () => swap(submission.b, null))
  })
})

describe('grader speaker annotations', () => {
  const annotated = (id, caller = actor.instructor) => one(
    'SELECT public.viva_transcript_annotated_read($1::uuid, $2::bigint) AS t', [caller, id]).then(row => row.t)
  const correct = (id, rev, scope, segment, role, caller = actor.instructor) => one(
    'SELECT public.viva_transcript_speakers_set($1::uuid, $2::bigint, $3, $4, $5::bigint, $6) AS t',
    [caller, id, rev, scope, segment, role]).then(row => row.t)
  const bulk = (id, rev, caller) => correct(id, rev, 'all_student', null, 'student', caller)
  const row = (id, rev, segment, role, caller) => correct(id, rev, 'segment', segment, role, caller)
  beforeEach(async () => {
    for (const id of [submission.b, submission.c, submission.approved, submission.removed]) await save(id)
  })

  it('saves only one utterance of a shared raw voice, preserves IDs and timing, and distinguishes restoration', async () => {
    const initial = await annotated(submission.b)
    const first = initial.segments[0]
    assert.equal(initial.can_correct_speakers, true)
    const saved = await row(submission.b, 0, first.segment_id, 'student', actor.taGrader)
    assert.deepEqual(saved.segments, [{ ...first, speaker: 'student', original_speaker: 'examiner' }, ...initial.segments.slice(1)])
    assert.deepEqual(saved.speakers, initial.speakers)
    assert.deepEqual(await annotated(submission.b), saved)
    assert.deepEqual((await read(submission.b)).segments, saved.segments)
    assert.equal(saved.speaker_revision, 1)
    assert.deepEqual(await row(submission.b, 0, first.segment_id, 'student'), saved)
    const restored = await row(submission.b, 1, first.segment_id, 'examiner')
    assert.deepEqual(restored.segments, initial.segments)
    assert.equal(restored.speaker_revision, 2)
    assert.equal((await one("SELECT count(*)::int AS n FROM public.audit_logs WHERE action = 'transcript.speakers_corrected'")).n, 2)
  })

  it('labels every segment Student including unknown, preserves the before-labels and isolates submissions', async () => {
    const before = await annotated(submission.c)
    const other = await annotated(submission.b)
    const after = await bulk(submission.c, 0, actor.taBySubmission)
    assert.deepEqual(after.segments.map(s => s.speaker), Array(5).fill('student'))
    assert.deepEqual(after.segments.map(s => s.original_speaker), ['examiner', undefined, 'examiner', undefined, 'unknown'])
    assert.deepEqual(await speakers(submission.c), Array(5).fill('student'))
    assert.deepEqual(await annotated(submission.c), after)
    assert.deepEqual(await bulk(submission.c, 0), after)
    assert.deepEqual(await annotated(submission.b), other)
    const audit = await one("SELECT actor_user_id, new_value FROM public.audit_logs WHERE action = 'transcript.speakers_corrected'")
    assert.equal(audit.actor_user_id, actor.taBySubmission)
    assert.deepEqual(audit.new_value, { revision: 1, scope: 'all_student', speaker: 'student', changed_segments: 3 })
    const last = before.segments.at(-1)
    assert.deepEqual((await row(submission.c, 1, last.segment_id, 'unknown')).segments.at(-1), last)
  })

  it('protects a later single-row correction from a stale bulk retry and interoperates with an earlier whole-transcript swap', async () => {
    await swap(submission.b, true)
    const initial = await annotated(submission.b)
    assert.equal(initial.speakers_swapped, true)
    const all = await bulk(submission.b, initial.speaker_revision)
    const next = await row(submission.b, all.speaker_revision, all.segments[1].segment_id, 'examiner')
    await expectSqlState('PT412', () => bulk(submission.b, initial.speaker_revision))
    assert.deepEqual(await annotated(submission.b), next)
    assert.deepEqual(next.segments[1], initial.segments[1])
    await swap(submission.b, false)
    const flipped = await annotated(submission.b)
    assert.equal(flipped.segments[3].speaker, 'examiner')
    assert.equal(flipped.segments[3].original_speaker, 'student')
    assert.equal(flipped.segments[4].original_speaker, 'unknown')
  })

  it('rejects wrong segment IDs and malformed scopes atomically', async () => {
    const initial = await annotated(submission.b)
    const foreign = (await annotated(submission.c)).segments[0].segment_id
    for (const [scope, id, role] of [['segment', foreign, 'student'], ['segment', null, 'student'], ['all_student', null, 'examiner'],
      ['all_student', initial.segments[0].segment_id, 'student'], ['segment', initial.segments[0].segment_id, 'unknown']]) {
      await expectSqlState('PT422', () => correct(submission.b, 0, scope, id, role))
    }
    assert.deepEqual(await annotated(submission.b), initial)
  })

  it('allows owning students and approved graders to read corrections but protects writes', async () => {
    await bulk(submission.b, 0)
    assert.equal((await annotated(submission.b, actor.studentB)).can_correct_speakers, false)
    assert.equal((await annotated(submission.approved)).can_correct_speakers, false)
    for (const caller of [actor.studentB, actor.taOther, actor.foreignInstructor]) {
      await expectSqlState('PT403', () => bulk(submission.b, 1, caller))
    }
    await expectSqlState('PT401', () => bulk(submission.b, 1, actor.inactive))
    await expectSqlState('PT403', () => bulk(submission.removed, 0))
    await expectSqlState('PT409', () => bulk(submission.approved, 0))
    await expectSqlState('PT409', () => bulk(submission.a, 0))
  })
})

describe('transcript read (section 24)', () => {
  beforeEach(async () => {
    // The older attempt was transcribed while it was still the active one.
    const activate = async (on, off) => {
      await db.query('UPDATE public.submissions SET is_active = false WHERE id = $1::bigint', [off])
      await db.query('UPDATE public.submissions SET is_active = true WHERE id = $1::bigint', [on])
    }
    await activate(submission.aOld, submission.a)
    await save(submission.aOld)
    await activate(submission.a, submission.aOld)
    for (const id of [submission.b, submission.c, submission.removed, submission.approved]) {
      await save(id)
    }
  })

  it('returns numbered segments with mapped speakers, and the swap', async () => {
    const result = await read(submission.b)
    assert.equal(result.submission_id, submission.b)
    assert.equal(result.speech_model, 'whisperx-large-v3')
    assert.equal(result.speakers_swapped, false)
    assert.ok(result.completed_at)
    assert.deepEqual(result.speakers.map(s => [s.raw_speaker, s.speaker]),
      [['SPEAKER_00', 'student'], ['SPEAKER_01', 'examiner'], ['SPEAKER_02', 'unknown']])
    assert.deepEqual(result.segments.map(({ segment_id, ...rest }) => rest), SEGMENTS.map(s => ({
      ...s, speaker: { SPEAKER_00: 'student', SPEAKER_01: 'examiner', SPEAKER_02: 'unknown' }[s.raw_speaker],
    })))
    const { rows } = await db.query('SELECT id::text FROM public.transcript_segments WHERE submission_id = $1::bigint ORDER BY segment_no', [submission.b])
    assert.deepEqual(result.segments.map(s => s.segment_id), rows.map(row => row.id))
    await swap(submission.b, true)
    const swapped = await read(submission.b)
    assert.equal(swapped.speakers_swapped, true)
    assert.deepEqual(swapped.segments.map(s => s.speaker), ['student', 'examiner', 'student', 'examiner', 'unknown'])
  })

  it('lets graders, the owning student, and readers of older attempts and approved exams read', async () => {
    for (const [caller, id] of [[actor.taGrader, submission.b], [actor.taBySubmission, submission.c], [actor.studentB, submission.b],
      [actor.studentA, submission.aOld], [actor.instructor, submission.aOld], [actor.instructor, submission.approved]]) {
      assert.equal((await read(id, caller)).submission_id, id)
    }
  })

  it('refuses everyone else and writes nothing', async () => {
    const audits = (await one('SELECT count(*)::int AS n FROM public.audit_logs')).n
    for (const [caller, id] of [[actor.studentA, submission.b], [actor.taOther, submission.b], [actor.taBySubmission, submission.b],
      [actor.foreignInstructor, submission.b], [actor.instructor, submission.removed], [actor.studentRemoved, submission.removed]]) {
      await expectSqlState('PT403', () => read(id, caller), 'Transcript access is not permitted')
    }
    await expectSqlState('PT401', () => read(submission.b, actor.inactive))
    await expectSqlState('PT401', () => read(submission.b, actor.missing))
    await expectSqlState('PT404', () => read(submission.missing), 'Submission not found')
    await expectSqlState('PT422', () => read(null))
    await expectSqlState('PT409', () => read(submission.a), 'Transcript is not ready')
    assert.equal((await one('SELECT count(*)::int AS n FROM public.audit_logs')).n, audits)
  })
})
