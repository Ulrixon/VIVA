# Student cloud finalization and safe exam content, including final-file previews.
# Sourced by scripts/pre-pr-check.sh after deploying the committed backend.
# Synthetic authenticated upload/replay tests are documented separately in the PR;
# this shared helper intentionally does not log upload tokens or student content.

expect GET /health 200 '.status == "ok" and .version == $sha' \
  "The deployed backend matches the reviewed backend commit"
expect GET '/StudentExamSubmission?exam_id=1' 401 '.detail != null' \
  "Student exam content requires authentication"
expect POST /VerifyUpload 401 '.detail != null' \
  "Upload verification requires authentication before reading files"
expect POST /SubmitExam 401 '.detail != null' \
  "Final submission requires authentication before linking work"
expect GET /VerifyUpload 405 '' \
  "Upload verification is POST only"
expect GET /SubmitExam 405 '' \
  "Final submission is POST only"
expect POST /SubmitQuestionExam 401 '.detail != null' \
  "Submitting question videos requires an authenticated student"
expect GET /SubmitQuestionExam 405 '' \
  "Submitting question videos requires POST"
