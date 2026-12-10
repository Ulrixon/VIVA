# Database schema and tests

[viva_schema.sql](viva_schema.sql) is the application schema for an empty Supabase database. Its numbered sections define accounts, courses, exams, submissions, rubric scores, transcripts, evidence, approvals, reporting and audit records. Server-only functions enforce course or submission access using the verified actor supplied by the API. Browser access is restricted by grants and row-level security.

## Run the tests

Run the following from the repository root. Use Node.js 22.22.3 or newer and Python 3.10 or newer:

```sh
(cd database && npm ci --ignore-scripts && npm test)
python3 -m unittest discover -s database/tests -p 'test_*.py'
python3 database/generate_roster.py --check
```

The Node suite executes SQL with the locked PGlite development dependency, synthetic Auth records and local `anon`, `authenticated` and `service_role` roles. The Python tests check the seed data and validation rules. Neither suite needs a cloud account or Docker. PGlite uses a single in-memory connection. Use native PostgreSQL to verify deployment grants, migration history or concurrent locking.

## Initialize a disposable local Supabase database

Start Docker and install the Supabase CLI. From the repository root run `./database/init_db.sh` to start the local stack, **reset its database**, seed synthetic accounts and verify Auth and enrollment behavior. Use `./database/init_db.sh --no-seed` for an empty initialized database. Existing local data is erased by both commands. The script copies the schema into an initial CLI migration if that file is missing. If an older generated initial migration already exists, the script warns and continues building from the files in `supabase/migrations/`.

## Upgrade an existing database

Review the target's installed schema before applying SQL. [database/migrations](migrations/) contains incremental scripts for atomic submission, per-question videos, disagreement review, summary review and student feedback. The last of these installs section 36 of the canonical schema. Section 34 provides the exam statistics RPC. Section 37 provides draft summary jobs and depends on the summary review tables from task 19.3. For a feature without its own incremental file, review the corresponding block of the canonical schema and its dependencies against the target before applying it. [Statistics contract](../docs/api/exam-statistics-contract.md) · [Feedback contract](../docs/api/feedback-contract.md) · [Summary jobs](../docs/api/draft-summary-contract.md)

Use the reviewed incremental SQL for a populated target. Replaying the full bootstrap file can fail against existing objects. The scripts under `database/migrations/` are separate from the generated Supabase CLI migration directory. `./database/init_db.sh --remote` links the supplied project ref and pushes pending CLI migrations after confirmation. A previously recorded initial migration does not change when a new block is added to `viva_schema.sql`. The backend deploy workflow only releases the Worker. After a schema change, verify the installed function signatures and grants, then test the corresponding authenticated route with a synthetic record.

For a fresh demo project set up through the dashboard, install the schema in the SQL Editor, create the six confirmed synthetic Auth users named in [seed_test_data.sql](seed_test_data.sql), then run that script to enroll them in the test course. The [end-to-end test guide](../e2e/README.md) uses separate accounts and [seed_e2e_data.sql](seed_e2e_data.sql).

## Seed data

[seed_dev_data.py](seed_dev_data.py) creates the test accounts and the `CS 4520` test course, then loads two data files:

| File | Contents |
| --- | --- |
| [seed_data/roster.csv](seed_data/roster.csv) | 60 synthetic students (`viva.synth01@vt.edu` to `viva.synth60@vt.edu`, SIS IDs `SYNTH-0001` to `SYNTH-0060`), enrolled in `CS 4520` as students |
| [seed_data/rubrics.json](seed_data/rubrics.json) | Three sample rubrics (Binary Search Trees, Software Testing, Machine Learning model evaluation). Each becomes an unpublished exam titled `Sample: ...` in `CS 4520` |

With the existing `viva.student1` and `viva.student2`, the course has 62 students. All roster data is fictional; never add real student data to these files. The roster uses the same `email,full_name,sis_user_id` columns as the [student-list upload](../docs/api/student-list-upload.md), so it can also be used to test that feature.

Rubric rules, checked before the script changes anything: every criterion has at least two score levels, level points are between 0 and the criterion's `max_points` with at most two decimal places, the highest level equals `max_points`, level labels are unique within a criterion, and positions are numbered 1, 2, 3 in order.

### Change the data

- **Rubrics:** edit `rubrics.json` and run the seed script again. Criteria and levels removed from the file are removed from the database. A criterion that already has grades cannot be removed; the script stops with an error instead.
- **Roster:** do not edit `roster.csv` by hand. Change [generate_roster.py](generate_roster.py) and regenerate the file:

  ```sh
  python3 database/generate_roster.py           # rewrite roster.csv
  python3 database/generate_roster.py --check   # fail if roster.csv is out of date
  ```

  The generator uses a fixed random seed, so running it again produces the same file.

### Run the tests

The tests check the committed files and the validation rules. They need only Python 3.10 or later, with no database or network:

```sh
python3 -m unittest discover -s database/tests -p "test_*.py"
```

### Seed the hosted dev project

Run only the seed script. Do not use `init_db.sh --remote --seed` for this, because it also applies migrations (`supabase db push`) to the shared database.

Agree with the team before seeding the shared project. The script:

- creates any of the six test accounts that are missing, and **leaves existing ones unchanged**, including their passwords;
- creates or updates the 60 synthetic students and sets their password to `SEED_PASSWORD`;
- creates the course, enrollments, and sample exams, or updates them if they exist. Running it again does not create duplicates.

```sh
export SUPABASE_URL="https://<project-ref>.supabase.co"
# Make SUPABASE_SERVICE_ROLE_KEY and SEED_PASSWORD available in this shell
# from your credential store before running the script.
python3 database/seed_dev_data.py
```

The service role key bypasses Row Level Security. Set it only in your own terminal; never commit it, log it, or paste it into chat. The backend Worker has its own credential.

### Verify the seed

Run each query separately in the Supabase SQL Editor; it shows only the last result when several run together. Both queries only read data.

Students enrolled in the test course. Expected: `synthetic = 60` and `total_students = 62`.

```sql
SELECT count(*) FILTER (WHERE u.email LIKE 'viva.synth%') AS synthetic,
       count(*) AS total_students
FROM public.enrollments e
JOIN public.users u ON u.id = e.user_id
JOIN public.courses c ON c.id = e.course_id
WHERE c.code = 'CS 4520' AND c.term = 'Fall 2026' AND c.section = '001'
  AND e.course_role = 'student';
```

Score levels per rubric criterion. Expected: 11 rows, each with `level_count` of at least 2 and `top_points` equal to `max_points`. The `LEFT JOIN` keeps a criterion that has no levels in the result, with `level_count = 0`.

```sql
SELECT x.title, rc.position, rc.name, rc.max_points,
       count(rl.id) AS level_count, max(rl.points) AS top_points
FROM public.exams x
JOIN public.rubric_criteria rc ON rc.exam_id = x.id
LEFT JOIN public.rubric_levels rl ON rl.criterion_id = rc.id
WHERE x.title LIKE 'Sample:%'
GROUP BY x.title, rc.position, rc.name, rc.max_points
ORDER BY x.title, rc.position;
```
