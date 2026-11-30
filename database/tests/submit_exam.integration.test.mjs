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

const report = (who = actor.student, n = 1) => `uploads/${exam.open}/${who}/${n}.pdf`
const finalVideo = (who = actor.student, n = 1) => `submissions/${exam.open}/${who}/attempt-${n}/video.webm`
const finalReport = (who = actor.student, n = 1) => `submissions/${exam.open}/${who}/attempt-${n}/report.pdf`
async function submit(caller = actor.student, examId = exam.open, videoKey = key(), reportKey = report(), videoFinal = finalVideo(), reportFinal = finalReport()) {
  const { rows } = await db.query(
    'SELECT public.viva_submit_exam($1::uuid,$2::bigint,$3::text,$4::text,$5::text,$6::text) AS result',
    [caller,examId,videoKey,reportKey,videoFinal,reportFinal])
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

describe('question videos are linked to one authorized submission', () => {
  const questions = ['71', '72']
  const clips = questions.map(id => ({ question_id: id,
    key: `question-videos/${exam.open}/${actor.student}/${id}/00000000-0000-4000-8000-000000000001.mp4` }))
  const identity = `uploads/${exam.open}/${actor.student}/questions-hash`
  async function commit(manifest = clips, { who = actor.student, lookup = false, source = identity } = {}) {
    const args = [who, exam.open, source, report(), lookup ? null : finalVideo().replace('video.webm','answers.mp4'),
      lookup ? null : finalReport(), JSON.stringify(manifest)]
    const { rows } = await db.query('SELECT public.viva_submit_question_exam($1,$2,$3,$4,$5,$6,$7::jsonb) AS receipt', args)
    return rows[0].receipt
  }
  beforeEach(async () => {
    await db.query(`INSERT INTO public.questions (id, exam_id, question_number, prompt) OVERRIDING SYSTEM VALUE
      VALUES (72,$1,2,'Second'), (71,$1,1,'First')`, [exam.open])
  })
  it('stores every clip in exam order, preserves an earlier snapshot and replays the same submission', async () => {
    assert.deepEqual(await commit(clips, { lookup: true }), { found:false })
    const first = await commit()
    const { rows } = await db.query('SELECT public.viva_submission_clips($1) AS clips', [first.submission_id])
    assert.deepEqual(rows[0].clips, clips)
    await db.query('DELETE FROM public.questions WHERE id=71')
    assert.equal((await commit()).submission_id, first.submission_id)
    assert.equal((await submissions()).length, 1)
  })
  it('rejects missing, duplicate, reversed, foreign and stale IDs without changing the active attempt', async () => {
    await setExam({allow_multiple_attempts:true})
    await submit()
    for (const malformed of [[clips[0]], [clips[0],clips[0]], clips.toReversed(), [clips[0], {...clips[1],question_id:'73'}]]) {
      await expectSqlError('PT409','question_set_changed', () => commit(malformed))
    }
    await expectSqlError('PT403','not_owner', () => commit([clips[0], {...clips[1], key:clips[0].key}]))
    assert.deepEqual(await submissions(), [{video_r2_key:finalVideo(), is_active:true}])
  })
  it('checks assignment and single-attempt rules and keeps student roles out of the manifest table', async () => {
    await expectSqlError('PT403','not_rostered', () => commit(clips, {who:actor.removed}))
    await commit()
    await setExam({allow_multiple_attempts:false})
    await expectSqlError('PT409','resubmission_not_allowed', () => commit(clips, {source:identity+'2'}))
    const { rows } = await db.query("SELECT has_table_privilege('authenticated','public.submission_question_recordings','SELECT') AS readable, has_function_privilege('anon','public.viva_submission_clips(bigint)','EXECUTE') AS callable")
    assert.deepEqual(rows[0], {readable:false, callable:false})
  })
})
afterEach(async () => { await db.exec('ROLLBACK') })

describe('atomic video and required PDF submission', () => {
  it('lookup alone is nonmutating; submission links both immutable keys and canonical string IDs', async () => {
    assert.deepEqual(await submit(actor.student,exam.open,key(),report(),null,null),{found:false})
    assert.deepEqual(await submissions(),[])
    const r=await submit()
    assert.equal(typeof r.submission_id,'string'); assert.equal(r.exam_id,exam.open)
    assert.equal(r.student_id,actor.student); assert.equal(r.status,'uploaded'); assert.equal(r.replay,false)
    const {rows}=await db.query('SELECT video_r2_key,report_r2_key,video_upload_key,report_upload_key,is_active FROM public.submissions')
    assert.deepEqual(rows,[{video_r2_key:finalVideo(),report_r2_key:finalReport(),video_upload_key:key(),report_upload_key:report(),is_active:true}])
  })
  it('same pair replays the first committed keys, preserving downstream status and one submission',async()=>{
    const first=await submit()
    await db.query("UPDATE public.submissions SET status='transcribing' WHERE id=$1::bigint",[first.submission_id])
    const again=await submit(actor.student,exam.open,key(),report(),finalVideo(actor.student,9),finalReport(actor.student,9))
    assert.deepEqual(again,{...first,status:'transcribing',replay:true})
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
  })
  it('lookup replays after deadline but refuses a new submitted pair',async()=>{
    const first=await submit(); await setExam({due_at:'now()'})
    assert.equal((await submit(actor.student,exam.open,key(),report(),null,null)).submission_id,first.submission_id)
    await expectSqlError('PT403','exam_closed',()=>submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),finalReport(actor.student,2)))
    assert.equal((await submissions()).length,1)
  })
  it('same video with a different report cannot change the original submission',async()=>{
    await submit()
    await expectSqlError('PT409','submission_upload_conflict',()=>submit(actor.student,exam.open,key(),report(actor.student,2)))
    const {rows}=await db.query('SELECT report_r2_key,report_upload_key FROM public.submissions')
    assert.deepEqual(rows,[{report_r2_key:finalReport(),report_upload_key:report()}])
  })
  it('missing report/final key or non-owned source never replaces an existing active row',async()=>{
    await submit()
    await expectSqlError('PT403','not_owner',()=>submit(actor.student,exam.open,key(actor.student,2),null))
    await expectSqlError('PT403','not_owner',()=>submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),null))
    await expectSqlError('PT403','not_owner',()=>submit(actor.student,exam.open,key(actor.other),report()))
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
  })
  it('refuses missing/unpublished/closed exams, nonstudents, removed students and inactive accounts',async()=>{
    await expectSqlError('PT404','exam_not_found',()=>submit(actor.student,exam.missing))
    await expectSqlError('PT403','not_course_student',()=>submit(actor.ta,exam.open,key(actor.ta),report(actor.ta),finalVideo(actor.ta),finalReport(actor.ta)))
    await expectSqlError('PT403','not_rostered',()=>submit(actor.removed,exam.open,key(actor.removed),report(actor.removed),finalVideo(actor.removed),finalReport(actor.removed)))
    await expectSqlError('PT401','Account is inactive or missing',()=>submit(actor.inactive))
    await expectSqlError('PT401','Account is inactive or missing',()=>submit(actor.missing))
    await setExam({is_published:'false'})
    await expectSqlError('PT403','exam_not_published',()=>submit())
    assert.deepEqual(await submissions(),[])
  })
  it('removal or enrollment revocation prevents even a replay lookup',async()=>{
    await submit()
    await db.query("UPDATE public.exam_assignments SET status='removed' WHERE student_id=$1::uuid AND exam_id=$2::bigint",[actor.student,exam.open])
    await expectSqlError('PT403','not_rostered',()=>submit(actor.student,exam.open,key(),report(),null,null))
    await db.query("UPDATE public.exam_assignments SET status='active' WHERE student_id=$1::uuid AND exam_id=$2::bigint",[actor.student,exam.open])
    await db.query('DELETE FROM public.enrollments WHERE user_id=$1::uuid AND course_id=$2::bigint',[actor.student,course])
    await expectSqlError('PT403','not_course_student',()=>submit(actor.student,exam.open,key(),report(),null,null))
  })
  it('enforces single attempts and keeps the original active submission on rejection',async()=>{
    await setExam({allow_multiple_attempts:'false'}); await submit()
    await expectSqlError('PT409','resubmission_not_allowed',()=>submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),finalReport(actor.student,2)))
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
  })
  it('refuses a new attempt after the exam grades are approved, but still replays',async()=>{
    await submit()
    await db.query('INSERT INTO public.grade_approvals (exam_id, approved_by) VALUES ($1::bigint, $2::uuid)', [exam.open, actor.instructor])
    assert.equal((await submit()).replay, true)
    await expectSqlError('PT409','grades_locked',()=>submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),finalReport(actor.student,2)))
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
  })
  it('a valid new attempt makes only the new complete pair active',async()=>{
    await submit(); await submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),finalReport(actor.student,2))
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:false},{video_r2_key:finalVideo(actor.student,2),is_active:true}])
  })
  it('legacy completed staging video conflicts instead of creating a second submission',async()=>{
    await db.query('SELECT public.viva_upload_complete($1::uuid,$2::bigint,$3::text)',[actor.student,exam.open,key()])
    await expectSqlError('PT409','submission_upload_conflict',()=>submit())
    assert.deepEqual(await submissions(),[{video_r2_key:key(),is_active:true}])
  })
  it('legacy completion after atomic submission replays the complete immutable pair without creating or deactivating rows',async()=>{
    const first=await submit()
    await db.query("UPDATE public.submissions SET status='ready_for_grading' WHERE id=$1::bigint",[first.submission_id])
    const {rows:[legacy]}=await db.query('SELECT public.viva_upload_complete($1::uuid,$2::bigint,$3::text) AS result',[actor.student,exam.open,key()])
    assert.equal(String(legacy.result.submission_id),first.submission_id)
    assert.equal(legacy.result.replay,true)
    const {rows}=await db.query('SELECT video_r2_key,report_r2_key,status,is_active FROM public.submissions')
    assert.deepEqual(rows,[{video_r2_key:finalVideo(),report_r2_key:finalReport(),status:'ready_for_grading',is_active:true}])
    await setExam({due_at:'now()'})
    const {rows:[afterDeadline]}=await db.query('SELECT public.viva_upload_complete($1::uuid,$2::bigint,$3::text) AS result',[actor.student,exam.open,key()])
    assert.equal(String(afterDeadline.result.submission_id),first.submission_id)
    assert.equal(afterDeadline.result.replay,true)
    assert.equal((await submissions()).length,1)
  })
  it('legacy completion cannot replay another student’s finalized upload identity',async()=>{
    await submit()
    await expectSqlError('PT403','not_owner',()=>db.query('SELECT public.viva_upload_complete($1::uuid,$2::bigint,$3::text)',[actor.other,exam.open,key()]))
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
    assert.deepEqual(await submissions(actor.other),[])
  })
  it('failed insert rolls back deactivation of the prior active submission',async()=>{
    await submit()
    await db.exec('SAVEPOINT expected_error')
    await assert.rejects(()=>submit(actor.student,exam.open,key(actor.student,2),report(actor.student,2),finalVideo(actor.student,2),finalReport()),error=>error.code==='23505')
    await db.exec('ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error')
    assert.deepEqual(await submissions(),[{video_r2_key:finalVideo(),is_active:true}])
  })
  it('legacy report completion replays an atomic source and cannot replace its immutable PDF', async () => {
    const first = await submit()
    const attach = (who, reportKey) => db.query(
      'SELECT public.viva_report_attach($1::uuid,$2::bigint,$3::text) AS result', [who, exam.open, reportKey])
    const { rows: [replay] } = await attach(actor.student, report())
    assert.equal(String(replay.result.submission_id), first.submission_id)
    assert.equal(replay.result.replay, true)
    assert.equal(typeof replay.result.attached_at, 'string')
    await expectSqlError('PT409', 'submission_upload_conflict', () => attach(actor.student, report(actor.student, 2)))
    await expectSqlError('PT403', 'not_owner', () => attach(actor.other, report()))
    await setExam({ due_at: 'now()' })
    assert.equal((await attach(actor.student, report())).rows[0].result.replay, true)
    const { rows } = await db.query('SELECT report_r2_key, report_upload_key FROM public.submissions')
    assert.deepEqual(rows, [{ report_r2_key: finalReport(), report_upload_key: report() }])
  })
  it('legacy report replay supports atomic pairs created before report timestamps were added', async () => {
    const first = await submit()
    await db.query('UPDATE public.submissions SET report_uploaded_at = NULL WHERE id = $1::bigint', [first.submission_id])
    const migration = await readFile(new URL('../migrations/2026-11-11-submit-exam.sql', import.meta.url), 'utf8')
    await db.exec('SET LOCAL ROLE postgres')
    await db.exec(migration)
    await db.exec('SET LOCAL ROLE service_role')
    const { rows: [replay] } = await db.query(
      'SELECT public.viva_report_attach($1::uuid,$2::bigint,$3::text) AS result', [actor.student, exam.open, report()])
    assert.equal(String(replay.result.submission_id), first.submission_id)
    assert.equal(replay.result.replay, true)
    assert.equal(replay.result.attached_at, first.uploaded_at)
    const { rows: [stored] } = await db.query('SELECT report_r2_key, report_uploaded_at FROM public.submissions')
    assert.equal(stored.report_r2_key, finalReport())
    assert.equal(stored.report_uploaded_at, null, 'Replay must not mutate or backfill the saved submission')
  })
  it('migration is additive/re-applicable and its RPC is service-role-only',async()=>{
    const first=await submit()
    const migration=await readFile(new URL('../migrations/2026-11-11-submit-exam.sql',import.meta.url),'utf8')
    const canonical=await readFile(new URL('../viva_schema.sql',import.meta.url),'utf8')
    // Section 27 is in the schema verbatim; later sections (28, grade approval) follow it.
    assert(canonical.includes(migration))
    const legacyStart=canonical.lastIndexOf('CREATE OR REPLACE FUNCTION public.viva_upload_complete(')
    const legacyEnd=canonical.indexOf('GRANT EXECUTE ON FUNCTION public.viva_upload_complete(uuid, bigint, text) TO service_role;',legacyStart)+'GRANT EXECUTE ON FUNCTION public.viva_upload_complete(uuid, bigint, text) TO service_role;'.length
    assert(migration.includes(canonical.slice(legacyStart,legacyEnd)),'Additive migration must deploy the canonical legacy replay fix')
    await db.exec('SET LOCAL ROLE postgres')
    await db.exec(migration); await db.exec(migration)
    await db.exec('SET LOCAL ROLE service_role')
    assert.equal((await submit(actor.student,exam.open,key(),report(),null,null)).submission_id,first.submission_id)
    const {rows}=await db.query(`SELECT p.prosecdef,p.proconfig,
      has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
      has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
      FROM pg_proc p WHERE p.oid='public.viva_submit_exam(uuid,bigint,text,text,text,text)'::regprocedure`)
    assert.equal(rows[0].prosecdef,false);assert(rows[0].proconfig.includes('search_path=""'))
    assert.deepEqual([rows[0].service_execute,rows[0].anon_execute,rows[0].authenticated_execute],[true,false,false])
  })
})
