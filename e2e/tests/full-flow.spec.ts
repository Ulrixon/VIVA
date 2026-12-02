import { expect, test, type Page } from '@playwright/test'
import { accessToken, selectOptionContaining, signIn } from '../support/app'
import { API_URL, env } from '../support/env'
import { pdf, studentList } from '../support/files'

// Task 18.1: login → create exam → roster → submit → transcribe → grade → approve → export,
// against the hosted dev app. Every run makes a new exam in the E2E course; approved exams
// can't be deleted, so old runs stay in that course by design.

const RUN = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${Math.random().toString(36).slice(2, 6)}`
const TITLE = `E2E BST ${RUN}`
const CRITERION = 'BST definition and ordering property'
const SCORE = '8'

test('instructor and student complete one exam from creation to Canvas export', async ({ browser }) => {
  const instructorContext = await browser.newContext()
  const studentContext = await browser.newContext()
  const instructor = await instructorContext.newPage()
  const student = await studentContext.newPage()
  let examId = ''

  try {
    await test.step('instructor signs in', async () => {
      await signIn(instructor, env.instructor, /\/instructor/)
    })

    await test.step('instructor creates the exam with a rubric', async () => {
      await instructor.getByRole('button', { name: '+ New Exam' }).click()
      // Scope to the form: the side navigation has a "Courses" link that also matches /^Course/.
      // Names match as substrings unless exact: the sample-answer box's name contains "Question 1".
      const builder = instructor.locator('form.exam-builder__main')
      await builder.getByLabel(/^Exam Title/).fill(TITLE)
      await selectOptionContaining(builder.getByRole('combobox', { name: /^Course/ }), env.course)
      await builder.getByLabel('Instructions', { exact: true }).fill('Answer aloud in your own words.')
      await builder.getByRole('textbox', { name: 'Question 1', exact: true }).fill('What is a binary search tree?')
      await builder.getByLabel(/^Sample answer/).fill(
        'A binary tree where left subtree values are smaller and right subtree values are larger, at every node.')

      await builder.getByRole('button', { name: '+ Add Criterion', exact: true }).click()
      await builder.getByLabel(/^Name/).fill(CRITERION)
      await builder.getByLabel(/^Max points/).fill('10')
      await builder.getByLabel('Label for criterion 1, level 1', { exact: true }).fill('Excellent')
      await builder.getByLabel('Points for criterion 1, level 1', { exact: true }).fill('10')

      await instructor.getByRole('button', { name: 'Create Exam', exact: true }).click()
      await expect(instructor.getByRole('heading', { name: `Exam created: ${TITLE}` })).toBeVisible()
      examId = (await instructor.locator('dt', { hasText: 'Exam ID' }).locator('xpath=following-sibling::dd[1]').innerText()).trim()
      expect(examId).toMatch(/^\d+$/)
    })

    await test.step('instructor publishes the exam', async () => {
      const settings = instructor.getByRole('region', { name: 'Exam Settings & Publish' })
      await settings.getByLabel('Publish Exam', { exact: true }).check()
      await settings.getByRole('button', { name: 'Update Exam', exact: true }).click()
      await expect(settings.getByText('Rostered students can view and take this exam.')).toBeVisible()
    })

    await test.step('instructor uploads the student list', async () => {
      await instructor.goto('/instructor/students')
      await selectOptionContaining(instructor.locator('#setup-course'), env.course)
      await selectOptionContaining(instructor.locator('#setup-exam'), `(#${examId})`)
      await instructor.getByRole('button', { name: 'Open selected exam' }).click()
      // The upload silently ignores a file chosen before the current roster has loaded.
      await expect(instructor.getByText('No students are currently rostered.')).toBeVisible({ timeout: 60_000 })
      const file = instructor.getByLabel('Student list CSV', { exact: true })
      await expect(file).toBeEnabled()
      await file.setInputFiles(
        { name: 'e2e-students.csv', mimeType: 'text/csv', buffer: studentList(env.student.email) })
      // Both tables sit in scrollable regions that carry the accessible name.
      await expect(instructor.getByRole('region', { name: 'Import preview table' })).toContainText(env.student.email)
      await instructor.getByRole('button', { name: 'Confirm student list' }).click()
      await expect(instructor.getByRole('region', { name: 'Current roster table' })).toContainText(env.student.email, { timeout: 60_000 })
    })

    await test.step('student records an answer, attaches a report and submits', async () => {
      await signIn(student, env.student, /\/student/)
      await student.getByRole('button', { name: `Open exam for ${TITLE}` }).click()
      await expect(student.getByRole('heading', { name: TITLE, exact: true })).toBeVisible()
      await expect(student.getByRole('heading', { name: 'Prepare response' })).toBeVisible()

      // Question 1 is already selected. Activating its prompt must still take the student to the recorder.
      await student.getByRole('radio', { name: 'Separate video for each question' }).check()
      await student.getByRole('button', { name: 'Answer question 1', exact: true }).click()
      const recorderHeading = student.getByRole('heading', { name: 'Record your response', exact: true })
      await expect(recorderHeading).toBeFocused()
      await expect(recorderHeading).toBeInViewport({ ratio: 1 })
      await expect(student.getByRole('button', { name: 'Stop', exact: true })).toBeDisabled()
      await student.getByRole('radio', { name: 'One video for the whole exam' }).check()

      // The fake microphone plays e2e/fixtures/answer.wav (about 20 seconds of synthetic speech).
      await student.getByRole('button', { name: 'Record', exact: true }).click()
      await expect(student.getByRole('button', { name: 'Stop', exact: true })).toBeEnabled()
      await student.waitForTimeout(22_000)
      await student.getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(student.getByText('Latest take selected · not submitted')).toBeVisible()

      await student.getByRole('button', { name: 'Continue to upload' }).click()
      await expect(student.getByRole('region', { name: 'Upload and submit', exact: true })).toBeVisible()
      await student.getByLabel('PDF report', { exact: true }).setInputFiles(
        { name: 'e2e-report.pdf', mimeType: 'application/pdf', buffer: pdf(`E2E report for ${TITLE}`) })
      await student.getByRole('button', { name: 'Upload files' }).click()
      await expect(student.getByRole('list', { name: 'Upload checklist' })).toContainText('✓ Selected files verified', { timeout: 5 * 60_000 })

      await student.getByLabel('I reviewed the uploaded videos and report.').check()
      await student.getByRole('button', { name: 'Submit answers' }).click()
      // A confirmed submission replaces the recorder with the "Submitted" summary for this exam.
      await expect(student.getByRole('heading', { name: 'Submitted', exact: true })).toBeVisible({ timeout: 60_000 })
      await expect(student.getByText(`been recorded for ${TITLE}. Submission #`)).toBeVisible()
    })

    await test.step('the submission is transcribed (CS Launch worker)', async () => {
      await instructor.goto(`/instructor/submissions?exam=${examId}`)
      await waitForStatus(instructor, 'Ready for review', env.transcriptTimeout)
    })

    await test.step('instructor scores the submission', async () => {
      await instructor.getByRole('button', { name: /^Grade submission for / }).click()
      const criterion = instructor.getByRole('group', { name: `Score criterion 1: ${CRITERION}` })
      await criterion.getByRole('textbox', { name: 'Your points', exact: true }).fill(SCORE)
      await criterion.getByRole('textbox', { name: /^Comment\b/ }).fill('E2E: clear definition; mention in-order traversal.')
      await criterion.getByRole('button', { name: 'Save score', exact: true }).click()
      await expect(instructor.getByText('1 of 1 criterion scored', { exact: true })).toBeVisible()
    })

    await test.step('instructor approves final grades', async () => {
      await instructor.goto(`/instructor/submissions?exam=${examId}`)
      await instructor.getByText('Final grade approval for this exam', { exact: true }).click()
      await instructor.getByRole('button', { name: 'Approve final grades…' }).click()
      await instructor.getByRole('button', { name: 'Approve final grades', exact: true }).click()
      await expect(instructor.getByText(/scores can no longer change/)).toBeVisible()
    })

    await test.step('instructor exports the Canvas CSV', async () => {
      // The instructor view has no Export button yet (backlog 15.3), so call the same API the button would.
      const response = await instructor.request.get(`${API_URL}/ExportGrades`, {
        params: { exam_id: examId },
        headers: { Authorization: `Bearer ${await accessToken(instructor)}` },
      })
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toContain('text/csv')
      const csv = await response.text()
      expect(csv.split(/\r?\n/).filter(Boolean).length).toBeGreaterThanOrEqual(2)
      await test.info().attach('canvas-export.csv', { body: csv, contentType: 'text/csv' })
    })
  } finally {
    await test.info().attach('run', { body: `exam ${examId || '(not created)'}: ${TITLE}`, contentType: 'text/plain' })
    await instructorContext.close()
    await studentContext.close()
  }
})

/** Refreshes the submissions list until the student's row reaches `label`; fails fast on a processing error. */
async function waitForStatus(page: Page, label: string, timeout: number): Promise<void> {
  const row = page.getByRole('row').filter({ hasText: env.student.email })
  let failure: string | null = null
  await expect(async () => {
    await page.getByRole('button', { name: 'Refresh submissions' }).click()
    const text = await row.innerText({ timeout: 10_000 })
    if (text.includes('Processing failed')) { failure = text; return }
    expect(text).toContain(label)
  }).toPass({ timeout, intervals: [15_000, 30_000, 60_000] })
  if (failure) throw new Error(`Transcription failed: ${failure}`)
}
