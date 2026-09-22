# Product Context

## User needs represented in the documents

### Instructor

The instructor grades a large class over several evenings and needs to move faster without losing control. She will trust an AI suggestion only when she can inspect its evidence and change it. She also needs a defensible record when a student questions a grade.

### Teaching assistant

The TA handles high grading volume with less rubric-design experience. He needs criterion definitions to remain visible, a quick path to accept a sound suggestion, and feedback when his scoring diverges from the instructor's standard.

### Student

The student is anxious about oral exams and dislikes unexplained numeric feedback. He needs a simple recording flow, mobile-accessible results, and feedback that points to the exact moment supporting a decision.

### Department chair

The chair needs aggregate evidence that standards are applied consistently across sections and needs records suitable for program review. The design does not yet define this persona's application role.

## Core product journey

1. **Authenticate:** Supabase Auth establishes identity and one of the documented roles.
2. **Create:** An instructor enters exam metadata, questions, rubric criteria, point values, sample answers, dates, and grader assignments.
3. **Submit:** A student works through one question at a time, records or re-records a response, attaches a report if required, completes a checklist, and submits.
4. **Process:** The recording is uploaded to object storage, queued for transcription, separated by speaker, and stored as timestamped transcript segments.
5. **Assist:** The AI receives the rubric, sample answers, and transcript segments, then returns only existing segment IDs with a proposed score and rationale.
6. **Review:** The grader sees the rubric beside the video and transcript, jumps to cited evidence, and accepts, overrides, or annotates criterion scores.
7. **Finalize:** An instructor approves the grade; the decision and timing are added to the audit trail.
8. **Report:** Students see evidence-linked feedback, instructors see class analytics, and approved grades are exported as CSV for manual Canvas upload.

## Intended screens

- Exam Builder
- Student Portal / oral-exam recording and submission
- Class Submissions list
- AI-Assisted Grading Workspace
- Student feedback detail
- Analytics and Class Performance dashboard
- Authentication and role-based navigation

The design sketches use a shared left navigation, top search/account area, white cards, light blue accents, and role-specific content within the same dashboard structure.

## Critical interactions

- Clicking a rubric criterion highlights its transcript evidence.
- “Jump to Evidence” seeks the video to the cited time.
- Voice commands cover operations such as accepting a suggestion or setting a score; the recognized command must be shown before it is saved.
- Keyboard controls must provide the same capabilities because browser speech support varies.
- A student may re-record before final submission.
- Video upload and playback use short-lived links instead of routing large media through the backend.

## Trust and safety expectations

- AI output is advisory and cannot finalize grades.
- The model may cite stored segment IDs but must not invent quotations.
- A backend citation checker must reject missing segments or segments from another submission; invalid evidence is displayed as unsupported rather than scored.
- Students may access only their own feedback and recordings.
- Grading actions, actor identity, and review time are intended to be auditable.
- Real student education records should not be used as development test data; the documents call for team-recorded mock exams and synthetic rosters.

## Product success signals proposed by the design

- Lower average review time.
- Less repeated playback and manual note-taking.
- Complete evidence coverage for rubric decisions.
- Human review/override history for AI suggestions.
- Consistency across graders and sections.
- Successful Canvas import without manual score re-entry.

Numeric targets and a formal evaluation plan have not yet been specified.
