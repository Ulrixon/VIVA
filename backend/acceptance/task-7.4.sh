# Sprint 2 task 7.4: PUT /UpdateStudentList.
# Run after merge and after the roster SQL (viva_schema.sql section 12) is applied to hosted dev.
# expect() cannot send headers or a body, so authenticated behavior is covered by
# pytest (tests/test_student_list.py) and database/tests/roster.integration.test.mjs.

expect PUT /UpdateStudentList 401 '' \
  "PUT /UpdateStudentList without a token is 401"
