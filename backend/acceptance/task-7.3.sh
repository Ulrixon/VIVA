# Sprint 2 task 7.3: GET /StudentList and POST /UploadStudentList.
# Run after merge and after the roster SQL (viva_schema.sql section 12) is applied to hosted dev.
# expect() cannot send headers or a body, so authenticated behavior is covered by
# pytest (tests/test_student_list.py) and database/tests/roster.integration.test.mjs.

expect GET "/StudentList?exam_id=1" 401 '' \
  "GET /StudentList without a token is 401"
expect POST /UploadStudentList 401 '' \
  "POST /UploadStudentList without a token is 401"
