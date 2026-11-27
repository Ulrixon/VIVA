import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// Run against the local app built with the synthetic origins in the task handoff.
const base = process.env.APP_ORIGIN ?? 'http://127.0.0.1:4173'
const output = process.env.SCREENSHOTS ?? 'artifacts'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
const id = '11111111-1111-4111-8111-111111111111'
const exp = Math.floor(Date.now() / 1000) + 3600
const user = { id, email: 'instructor@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: { role: 'instructor' }, user_metadata: {}, identities: [] }
const access = ['header', Buffer.from(JSON.stringify({ sub: id, exp, role: 'authenticated' })).toString('base64url'), 'fixture'].join('.')
const session = { access_token: access, refresh_token: 'test-only', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }
const criterion = { criterion_id: '11', position: 1, name: 'Clinical reasoning', description: 'Connect the observations to a conclusion.',
  max_points: '4.00', levels: [{ level_id: '31', label: 'Complete', points: '4.00', description: 'Each step is justified.' }] }
const workspace = { submission_id: '21', exam_id: '501', exam_title: 'Clinical reasoning oral exam', status: 'approved',
  error_message: null, rubric: { total_points: '4.00', criteria: [criterion] }, ai_suggestions: [], my_scores: [] }
const requests = []
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.route('https://*.viva.test/**', async route => {
  const req = route.request(), url = new URL(req.url())
  const send = (status, data) => route.fulfill({ status, json: data, headers: { 'access-control-allow-origin': base,
    'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' } })
  if (req.method() === 'OPTIONS') return send(200, {})
  if (url.hostname === 'auth.viva.test') {
    if (url.pathname === '/auth/v1/token') return send(200, session)
    if (url.pathname === '/auth/v1/user') return send(200, user)
    if (url.pathname === '/rest/v1/enrollments') return send(200, url.searchParams.get('course_role') === 'eq.instructor'
      ? [{ course: { id: '5', code: 'BIO', title: 'Physiology', term: 'Fall', section: '01' } }] : [])
  }
  assert.equal(req.headers().authorization, 'Bearer ' + access)
  if (url.pathname === '/SubmissionWorkspace') return send(200, workspace)
  if (url.pathname === '/SummaryReview') {
    assert.equal(req.method(), 'GET')
    assert.equal(url.searchParams.get('submission_id'), workspace.submission_id)
    return send(200, { submission_id: workspace.submission_id, saved_comment: null, locked: true, draft: null, decision: null })
  }
  if (url.pathname === '/IndividualSubmission') return send(200, { ...workspace, student: { student_id: id, full_name: 'Demo learner', email: 'student@example.test' },
    uploaded_at: '2026-11-23T12:00:00Z', duration_ms: null, is_active: true, has_report: false, video: null, report: null })
  if (url.pathname === '/PreliminaryGrading') return send(200, { job: null })
  if (url.pathname === '/StartPreliminaryGrading') { requests.push(req.method()); return send(409, { detail: 'Grades for this exam are approved', code: 'grades_locked' }) }
  if (url.pathname === '/Transcript') return send(409, { detail: 'Transcript unavailable' })
  if (url.pathname === '/exams') return send(200, [])
  throw Error('Unexpected test request ' + url.pathname)
})
try {
  await page.goto(base + '/instructor/submissions/21?exam=501')
  await page.getByLabel('Email', { exact: true }).fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill('test-only')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Grades for this exam are approved. Scores are read-only.').waitFor()
  const start = page.getByRole('button', { name: /start preliminary grading/i })
  await mkdir(output, { recursive: true })
  if (await start.count()) {
    const gradingResult = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/StartPreliminaryGrading' && response.request().method() === 'POST')
    await start.click()
    assert.equal((await gradingResult).status(), 409)
    await page.screenshot({ path: output + '/before.png' })
  }
  assert.deepEqual(requests, [], 'An approved submission offered a grading action rejected by the API (409)')
  await page.getByText('Preliminary grading is closed for this approved submission.').waitFor()
  await page.screenshot({ path: output + '/after.png' })
  assert.equal(errors.length, 0)
  console.log('Approved grading review passes after instructor sign-in. Zero rejected grading requests.')
} finally { await browser.close() }
