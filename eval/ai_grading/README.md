# AI vs hand grades (task 13.6)

The [November 26 evaluation](RESULTS.md) covers one binary-search-tree recording. The recording was submitted twice, and the final comparison counts it once. For a credential-free check, run `python3 -m unittest discover -s eval/ai_grading` from the repository root.

Measures how closely ARC's suggested scores (task 13.2, checked by 13.3) match the team's hand grades on mock exams graded in VIVA.

```
hosted database → export.sql (Supabase SQL Editor, Export CSV) → data/export.csv → agreement.py → Markdown report
```

## Quick run: re-grade one exam by hand

Use the blank hand-grading sheet to score the recording before viewing the model’s suggestions. The comparison reads the sheet and leaves grades in VIVA unchanged. Run the Python commands from the repository root.

1. Run `mkdir -p eval/ai_grading/data`. Export the exam with [export.sql](export.sql), then save the result as `eval/ai_grading/data/export.csv`. The query defaults to exam 17. See the export steps below to select other exams.
2. `python3 eval/ai_grading/agreement.py eval/ai_grading/data/export.csv --template > eval/ai_grading/data/hand.csv`
3. Watch each submission and fill the `points` column of `data/hand.csv` (0 to `max_points`; leave a line blank to skip it). Do not open the AI suggestions while grading.
4. `python3 eval/ai_grading/agreement.py eval/ai_grading/data/export.csv --hand eval/ai_grading/data/hand.csv`

The report compares the scores in the sheet with the AI suggestions.

## Run with the scores saved in VIVA

1. Record and grade mock exams in VIVA, and run AI grading on them. For a fair comparison, a grader should save their scores **before** AI grading runs (see "Blind only" below).
2. In the Supabase SQL Editor, open `export.sql`, set the exam IDs on the `select array[...]` line, run it, and choose **Export > CSV**.
3. Create `eval/ai_grading/data/` if necessary and save the file there as `export.csv`. Keep exports and filled sheets in this Git-ignored folder.
4. From the repository root:

```sh
python3 eval/ai_grading/agreement.py eval/ai_grading/data/export.csv
python3 -m unittest discover -s eval/ai_grading   # tests, synthetic data only
```

`agreement.py` needs only Python 3.11+ and imports the task 20.3 statistics from `backend/src`. `database/tests/ai_grading_export.integration.test.mjs` runs `export.sql` on the current schema.

## What is exported

One row per submission, criterion and grader, for active submissions of the chosen exams. No student or grader names or emails, comments, rationales or transcripts. Graders are labeled `grader_1`, `grader_2`, … within one export.

The AI score compared with a hand score is the suggestion the grader started from (`criterion_scores.ai_suggestion_id`), else the newest suggestion for that criterion, which is the one task 13.5 shows.

## What the numbers mean

The statistics are those of `GET /GraderAgreement` (task 20.3, [contract](../../docs/api/grader-agreement-contract.md)), with the AI as one of the two graders, so AI-vs-human numbers compare directly with human-vs-human ones.

- **Items**: score pairs compared. Only supported AI scores count; unsupported and failed suggestions have no points and are counted in the Data table instead.
- **Exact**: share of items with equal points. **Mean gap**, **Max gap**: absolute point difference.
- **AI − hand**: mean signed difference. Positive means the AI scores higher than the graders.
- **Weighted kappa**: Cohen's kappa with quadratic weights scaled by the criterion's maximum. 1 is perfect, 0 is chance level, below 0 is worse than chance. Empty with fewer than 2 items or no spread in the scores.
- **Mean total gap**: per exam and grader, the mean difference of submission totals, over submissions where the grader scored every criterion.
- **All exams** pools every exam and grader; a submission scored by two graders counts once per grader.

Three groups of hand scores:

- **All hand scores**.
- **Excluding Accept**: a score saved with Accept copies the AI score, so it always agrees and inflates the numbers.
- **Blind only**: scores last saved before the first AI suggestion for that criterion existed. Since task 13.5 the grading page shows AI suggestions, so later scores may be anchored on them. This is the fairest group.

## Limits

- Few graded mock exams give unstable numbers, kappa especially. Report the item counts with every result.
- A score edited after AI grading is not blind, even if the first version was.
- The AI's citations are not checked here; task 13.3 already rejects unsupported ones.
