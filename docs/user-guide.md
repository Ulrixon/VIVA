# VIVA user guide

How to use VIVA as an instructor, a teaching assistant (TA) or a student. Open the app at https://viva-dev.pages.dev in a recent Chrome, Edge, Firefox or Safari. Recording needs a camera, a microphone and permission to use them.

Use synthetic students and mock recordings on the shared development site. To explore the sample exam without creating an account, open one role link at a time: [student demo](https://viva-dev.pages.dev/demo/student), [TA demo](https://viva-dev.pages.dev/demo/ta), or [instructor demo](https://viva-dev.pages.dev/demo/instructor). Each link switches the active browser session to that demo account.

**Contents:** [Accounts and roles](#accounts-and-roles) · [Instructors](#instructors) · [TAs](#teaching-assistants) · [Students](#students) · [Admins](#admins) · [Keyboard shortcuts](#keyboard-shortcuts) · [Troubleshooting](#troubleshooting)

## Accounts and roles

1. On the sign-in page choose **Create an account**.
2. Enter your **vt.edu** email and a password. Other email addresses are refused.
3. Enter the 6-digit code emailed to you. **Resend code** sends a new one.

Every new account is a **student**. An admin changes an account to **instructor**. **TA** is not an account type: an instructor adds you as a TA to a course, and a **Grading** item then appears in your sidebar. A student who is on a course roster sees that course's exams as soon as they sign up with the same email.

Your email and role are in the top-right account menu, which also has **Sign out**.

## Instructors

The left sidebar has **Exams**, **Student List Upload**, **Submissions**, **Dashboard** and **Courses** (plus **Grading (TA)** if you are also a TA somewhere).

### 1. Create a course and add TAs

1. Open **Courses** and choose **New course**. Enter the course code, title, term and section, then **Create course**. You become its instructor.
2. Choose the course and enter a TA's vt.edu email under **Add a TA by vt.edu email**. A TA must already have a VIVA account. Assign TAs to a specific exam in that exam's settings (step 2).

### 2. Create an exam

1. Open **Exams → + New Exam**.
2. Enter the title and choose the course.
3. Add each question with its prompt and a sample answer. The sample answer is used for AI grading and is never shown to students.
4. Add rubric criteria. Each criterion has a name, a description, maximum points and optionally score levels (for example *Strong = 4, Weak = 2*). Graders see the descriptions and levels while they grade.
5. Choose **Create Exam**.
6. In **Exam Settings & Publish** (now enabled), set the due date, choose the graders (TAs who will grade this exam) and turn on publishing. Choose **Update Exam**.

Students only see an exam once it is published. To change it later, use **Exams → Edit**.

### 3. Upload the class roster

1. Open **Student List Upload**. Choose the course and the exam, then **Open selected exam**.
2. Choose a CSV file. It needs an `email` column; `full_name` and `sis_user_id` are optional. Up to 1,000 rows, vt.edu addresses only.
   ```csv
   email,full_name
   student1@vt.edu,Sample Student
   ```
3. Check the preview and any row errors, then choose **Confirm student list**.

Students who don't have an account yet are added when they sign up.

### 4. Follow submissions

Open **Submissions** and choose the exam. Each rostered student shows a status: **Not submitted**, **Uploaded**, **Transcribing**, **Ready for review**, **Graded**, **Approved** or **Processing failed**. Use the filter (for example **Needs attention**) and search, and **Refresh submissions** to update.

Transcription starts automatically after a student submits and usually takes a few minutes.

### 5. AI pre-grading (optional)

- **Whole class:** in the **AI pre-grading** panel on the Submissions page choose **Pre-grade class**. VIVA queues every submission that has a transcript and has not been graded by the AI yet; finished ones are skipped. The AI grades one submission at a time, about a minute each.
- **One submission:** in the grading workspace choose **Start preliminary grading** (or **Run preliminary grading again**).

Each suggestion has a score, a rationale and the transcript segments it relies on. A suggestion that cites words the student did not say (examiner speech, another submission or a segment that doesn't exist) is marked **Unsupported** and shows no score. AI suggestions are never saved as grades until a grader saves them.

AI grading can't start when the transcript isn't ready, the exam has no rubric or the grades are already approved.

### 6. Grade a submission

On the Submissions page choose **Grade submission** on a student's row. The workspace shows the rubric on the left and the video and transcript on the right.

- **Transcript:** click a segment to jump the video to it. If the speaker labels are wrong, use **Swap Speaker** on a segment, or **All Student Speaker** for a recording with only the student speaking.
- **Jump to Evidence:** select a criterion to highlight the segments its AI suggestion cites and seek the video to them.
- **Score each criterion:**
  - **Save suggested score** accepts the AI score.
  - Type **Your points** (or choose a level) and **Save score** to override.
  - Add a **Comment** to annotate.
- **Marked intervals:** under the video use **Mark start** and **Mark end** to save the parts of the recording that support your decision.
- **Draft summary.** After scoring all criteria and before final approval, a course instructor or the primary TA can choose **Draft summary**. When the worker finishes, review the draft total and text. Choose **Accept as submission comment** to save it, edit it before accepting, or choose **Discard draft**. The accepted comment appears in student feedback and in the comments CSV.
- **Written report:** the student's PDF is below the workspace.

Every saved score, with its old and new values and the time spent, is written to the audit log.

### 7. Approve final grades

1. On the Submissions page open **Final grade approval for this exam**. It shows each student's total and how many criteria are scored.
2. When every submission is fully scored choose **Approve final grades** and confirm.

Approval locks the exam: scores become read-only, students can no longer submit or replace their work, and students can see their feedback. Approval can't be undone in the app.

### 8. Export to Canvas

After approval, **Export to Canvas** offers two files:

- **Export Canvas CSV** – the gradebook import file. In Canvas open **Grades → Import**, choose the file, pick **A new assignment** (or map it to an existing points-based assignment), review the changes and save. If the course uses grading periods, create the assignment in Canvas first. Details: [Canvas gradebook CSV](api/canvas-gradebook-csv.md).
- **Export comments CSV** – the same students with scores and final comments, because Canvas can't import comments. Paste comments into SpeedGrader or keep the file as a record.

### 9. Review grader consistency

On the Submissions page:

- **TA grading drift** flags a TA whose average on a criterion differs from the instructors' average by more than 10% of its points (with at least 3 scores on each side).
- **Review grading disagreements** lists double-graded submissions with the largest difference between the two graders first.

Second-grader assignment currently requires a database assignment. See [remaining work](../README.md#remaining-work).

### 10. Dashboard

Open **Dashboard** and choose an exam from a course you teach. The page requests class statistics for that exam. It shows submission and grading counts, a score distribution, per-criterion averages and a student table. When no submissions have been fully graded, expect counts with empty charts. See the [dashboard guide](frontend/class-dashboard.md).

## Teaching assistants

1. Open **Grading** in the sidebar and choose an exam you were assigned to. You can also use **Open by submission ID**.
2. Choose **Grade submission** and grade exactly as described in [Grade a submission](#6-grade-a-submission), including **Start preliminary grading**.
3. If the exam shows **Your grading compared with the instructors**, it flags criteria where your average differs from the instructors' by more than 10% of the points.
4. You only see exams and submissions you were assigned to grade. You can't approve grades, export, or run **Pre-grade class**; those are instructor actions.

**Double grading:** if you are the second grader on a submission, the other grader's scores stay hidden until both of you have scored every criterion.

## Students

### Take an exam

1. Open **My Exams** and choose **Open exam**. (Try **Practice recording** first to check your camera and microphone; practice is never sent to your instructor.)
2. Read the questions and choose **One video for the whole exam** or **Separate video for each question**.
3. Choose your **Camera** and **Microphone**, press **Record**, answer, then **Stop**. Play it back; use **Re-record** if needed. You can also upload an existing MP4 or WebM file instead.
4. Choose your written **PDF report** (up to 25 MiB). Videos can total up to 500 MiB.
5. **Save draft** keeps your work in this browser if you need to stop.
6. Choose **Upload files** and keep the page open until every file says **Uploaded and verified**. **Retry failed files** keeps the ones that worked.
7. Play your videos and check your PDF, tick **I reviewed the uploaded videos and report** and choose **Submit answers**.
8. Wait for the **Submitted** confirmation with your submission number. Choosing or uploading files alone does not submit.

Later, **My Exams → Review submission** shows what you submitted. If the exam allows more than one attempt, you can submit again before the due date and the newest submission is graded; otherwise your first submission is final. Nothing can be submitted after your instructor approves grades.

### See your feedback

After your instructor approves grades, **My Exams → View feedback** shows your score and comment for each criterion. Select a criterion to play the part of your recording it refers to. The page works on phones. Before approval it says **Grading in progress**.

## Admins

- **Users** (`/admin`): change an account's role (student, instructor, admin), deactivate or reactivate an account. You can't change your own account.
- **Courses** (`/admin/courses`): see every course and manage its instructors.

## Keyboard shortcuts

In the grading workspace, when focus is not in a text field:

| Key | Action |
| --- | --- |
| **A** | Save suggested score (accept the AI score) |
| **O** | Focus the points field (override) |
| **C** | Focus the comment field |
| **J** / **K** | Next / previous criterion |
| **Enter** (in points) | Save score |
| **Ctrl+Enter** / **⌘+Enter** (in comment) | Save comment |

All workspace regions can be reached with **Tab**, and transcript rows can be played with the keyboard.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| No passcode email | Check spam, then **Resend code**. Only vt.edu addresses work. |
| A student sees no exams | The exam must be published, and the student must be on its roster with the same vt.edu email. |
| Camera or microphone doesn't work | Allow access in the browser's site settings, choose **Refresh devices**, and close other apps using the camera. Use **Practice recording** to test. |
| Upload fails | Keep the page open and choose **Retry failed files**. Check the size limits (500 MiB video, 25 MiB PDF). |
| Transcript says pending or processing | Transcription runs after submission; choose **Check again** after a few minutes. |
| "Preliminary grading can't start yet" | The transcript isn't ready, the exam has no rubric or grades are already approved. |
| Scores are read-only | Final grades are approved for this exam. |
| Export buttons are missing | Approve the final grades first. |
| A video link stopped playing | Links expire for privacy; the player renews them, or use **Refresh question video links**. |
