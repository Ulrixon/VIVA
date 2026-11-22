# Public boundary checks after deploying the reviewed backend. Authenticated
# edits, conflicts and permissions are exercised with synthetic data in
# tests/test_speakers.py and database/tests/transcription.integration.test.mjs.

expect GET /health 200 '.status == "ok" and .version == $sha' \
  "The deployed API matches the reviewed backend commit"
expect GET '/Transcript?submission_id=1&annotations=true' 401 '.detail != null' \
  "Annotated transcripts require a signed-in user"
expect POST /Transcript/Speakers 401 '.detail != null' \
  "Speaker corrections check authentication before reading the request body"
expect GET /Transcript/Speakers 405 '' \
  "Speaker corrections require POST"
