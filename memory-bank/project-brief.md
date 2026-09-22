# Project Brief

## Identity

VIVA stands for **Voice-Interactive Vetting System**. It is a proposed web application for creating, taking, reviewing, and reporting on recorded oral examinations.

Project authors named in the source documents: Rahil Desai, Cheng-Shun Chuang, Wei-Ju Li, and Anil Kommineni.

## Problem

Recorded oral exams are costly to grade at class scale. A ten-minute response takes roughly ten minutes to watch, evidence for different rubric criteria is scattered across the recording, and graders repeatedly seek through videos while keeping separate notes. Canvas accepts a final score and comment but does not preserve rubric evidence linked to exact moments in a recording. This creates duplicated work, weak traceability, and opportunities for inconsistent or mistyped grades.

## Proposed solution

VIVA centralizes the oral-exam lifecycle:

1. An instructor creates an exam with questions, rubric criteria, score levels, and sample answers.
2. A student records or uploads a response and attaches a written report when required.
3. The system transcribes the recording into timestamped, speaker-labeled segments.
4. An AI assistant proposes criterion-level scores, rationales, and references to existing transcript segment IDs.
5. A human grader verifies the evidence and accepts, overrides, or annotates every score.
6. The system stores the decision trail, exposes class analytics, gives students evidence-linked feedback, and prepares a Canvas-compatible CSV.

## Primary users

- **Instructors/professors:** define exams, grade, approve final results, review analytics, and export grades.
- **Teaching assistants:** grade assigned submissions using persistent rubric guidance and consistent benchmarks.
- **Students:** submit recordings and reports, then view feedback linked to their own recording.
- **Department/program leadership:** a stakeholder for aggregate consistency and accreditation reporting; the application role and permissions are not yet defined.

## Product principles

- Evidence before automation.
- Human approval before any AI suggestion becomes a final grade.
- Timestamp-based traceability from a rubric decision to the recording.
- Keyboard parity for every voice command.
- A consistent dashboard shell across creation, submission, grading, and analytics.
- Protected student recordings should not be exposed more broadly than necessary.

## Documented MVP

- Create oral exams/assignments with questions, rubrics, score levels, and sample answers.
- Let students submit a recorded video and a written report.
- Support grading input through voice and keyboard.
- Present AI-assisted evidence and suggested scores for human review and revision.
- Persist scores, comments, annotations, and relevant time intervals.
- Show individual and class-level performance statistics.
- Export approved results to a Canvas-compatible CSV.

## Stretch scope

- More autonomous AI grading assistance.
- A rater-disagreement view explaining differences between graders.
- Fraud or unauthorized-AI-use detection is mentioned only as a possible future idea, not as committed scope.

## Intended outcome

Reduce grading time and repeated playback while making each grade explainable, reviewable, and tied to evidence from the student's actual response.
