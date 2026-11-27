# Task 13.6 results — AI vs hand grades

Run 2026-11-26 by Wei-Ju Li. Method and definitions: [README](README.md).

## Setup

| Item | Value |
| --- | --- |
| Exam | 17, "Binary Search Trees – Oral Check 1": 4 criteria (Q1–Q4), 10 points each |
| Recording | 1 team-recorded mock exam, submitted twice (2 submissions of the same video) |
| AI scores | ARC `gpt-oss-120b`, prompt `13.1-v2`, one run per submission (2026-11-22 and 2026-11-24); all 8 suggestions supported by the citation checker |
| Hand scores | Wei-Ju Li re-graded the recording in the hand-grading sheet (`--template`), which does not show the AI scores. The scores saved in VIVA were not used. |

The tool's report counts 8 items because the video was submitted twice. Below, the recording is counted once.

## Results

| Criterion | AI | Hand | AI − hand |
| --- | --- | --- | --- |
| Q1 – BST definition and ordering property | 10 | 10 | 0 |
| Q2 – Insertion path for value 7 | 10 | 7 | +3 |
| Q3 – Search time complexity | 4 | 4 | 0 |
| Q4 – Deleting a node with two children | 7 | 7 | 0 |
| **Total** | **31/40** | **28/40** | **+3** |

- **Agreement with the hand grade:** the AI gave the same score on 3 of 4 criteria. The mean gap is 0.75 points per criterion (on 10-point criteria).
- **The only difference is Q2:** the AI gave full marks and the hand grade was 7/10, so the AI was 3 points more generous.
- **Consistency between AI runs:** the two AI runs on the same video, two days apart, gave identical scores on all 4 criteria.
- **Weighted kappa** cannot be measured here: it needs several recordings of different quality.

## Limits

- 1 recording and 1 hand grader: a first check, not a reliable measure of AI accuracy.
- One person graded by hand, so the hand grade is also one opinion. A second hand grader would show how much humans disagree on the same rubric (task 20.3 measures that).
- Two runs on one video show the AI is consistent on this exam, not on every exam.

## Next steps

- Read the AI rationale for Q2 to see why it gave full marks, and whether the Q2 rubric levels need clearer wording (for example, what a partly correct insertion path earns).
- Record and blind-grade more mock exams with different answer quality (strong, average, weak), so that agreement and kappa can be measured.
