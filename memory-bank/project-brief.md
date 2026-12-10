# Project brief

VIVA (Voice-Interactive Vetting System) is a Virginia Tech CS 5934 capstone project by Anil Kommineni, Cheng-Shun Chuang, Rahil Desai and Wei-Ju Li. It supports creating, taking and grading recorded oral examinations. The original proposal and design are under [docs](../docs/). The [project README](../README.md) describes the implementation at handoff.

## Problem and goal

An instructor reviewing sixty ten-minute recordings would spend ten hours watching them once. Replaying passages while completing a separate rubric takes more time. Students who receive a score and a general comment may struggle to locate the answer the grader discussed. VIVA's goal is to shorten that search and link a grading decision to the recorded evidence supporting it.

## Delivered workflow

An instructor publishes an exam and rubric. A student submits video and a PDF, and a transcription worker produces speaker-labeled timestamps. Graders review the rubric alongside the video, check any AI suggestions and choose scores and evidence. The instructor approves the grades. Students can view their feedback and instructors can download a Canvas gradebook CSV. The instructor dashboard uses per-exam statistics. [User guide](../docs/user-guide.md) · [Statistics contract](../docs/api/exam-statistics-contract.md)

## Evaluation and scope

The evaluation includes one mock recording scored by hand and by the model. It does not establish time savings or accuracy across a class. A department-chair comparison exists as a preview component; live cross-section reporting still needs an authorization and data model. [Evaluation results](../eval/ai_grading/RESULTS.md) · [Section comparison](../docs/frontend/chair-section-comparison.md)
