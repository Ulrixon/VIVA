# AssemblyAI Access Check: Design

Date: 2026-10-10. Status: design approved in chat; spec awaiting review.

## Goal

Confirm the team's AssemblyAI key works for VIVA's planned transcription settings, and record how the key is held and rotated. No application code: the transcription worker belongs to whoever owns transcription.

Done means:

- A dry-run-by-default probe script that, with `--live`, transcribes AssemblyAI's public sample audio and reports whether the model name, speaker labels, and millisecond word timestamps work as VIVA's schema expects.
- Unit tests for the probe with a mocked HTTP transport.
- `docs/integrations/assemblyai.md` with documented facts, the live result, the key arrangement, and open questions.
- `ASSEMBLYAI_API_KEY=` in `backend/.dev.vars.example`.
- Memory-bank updates.

## Confirmed requirements and facts

- Team agreement, reported by Rahil Desai on 2026-10-10: the team shares one AssemblyAI API key on the free tier ($50 credit). The current key is on Rahil Desai's account. When the credit runs out, another member's account provides the next key.
- `database/viva_schema.sql` stores media times as integer milliseconds "matching AssemblyAI timestamps", plus `assemblyai_id` and `speech_model` per transcript and a `raw_speaker` label.
- `memory-bank/architecture.md` names `/v2/transcript`, `universal-3-pro`, speaker labels enabled.
- `httpx` is already a backend dev dependency on `main`; `.gitignore` ignores `.dev.vars` and allows `.dev.vars.example`.

## What AssemblyAI documents (checked 2026-10-10)

- `POST https://api.assemblyai.com/v2/transcript`, header `authorization: <key>`. Body: `audio_url`, `speech_models` (array; `speech_model` deprecated), `speaker_labels`.
- The API reference lists `universal-3-5-pro` and `universal-2`; the pricing page gives `universal-3-pro` as the API value for "Universal-3.5 Pro". The probe settles which name the API accepts.
- Response: `id`, `status` (`queued`, `processing`, `completed`, `error`), `words[]` with `start`/`end`/`speaker`, `utterances[]`, `speech_model_used`, `audio_duration` (seconds). Word timestamp units are not stated; millisecond is inferred.
- Pricing: about $0.21/hr for the model, plus about $0.02/hr for speaker labels. New accounts get $50 credit; free accounts allow 2 members.
- Retention: transcripts kept 30 days by default; adjustable in the dashboard (down to 1 day); deletable through the API.
- Terms (effective 2026-07-01): the license is "personal, non-transferable"; §2.4(h) forbids bypassing access restrictions; §4.3 allows training on customer data, with opt-out only "to the extent applicable to Customer's pricing plan".

## Design

### Probe: `backend/scripts/assemblyai_probe.py`

- No arguments: prints the checks it would run and sends nothing.
- `--live`: reads `ASSEMBLYAI_API_KEY` from the environment (exit 2 with a message if unset). For each model name in `["universal-3-5-pro", "universal-3-pro"]`:
  1. Submit AssemblyAI's public sample audio URL with `speaker_labels: true`.
  2. Poll `GET /v2/transcript/{id}` every 3 seconds until `completed` or `error`, up to 5 minutes.
  3. Record: requested model, `speech_model_used`, status or error, `audio_duration`, word count, whether every word's `end` is at most `audio_duration * 1000` + 1000 and the last word's end exceeds `audio_duration * 100` (millisecond check), speaker count, elapsed seconds.
  4. `DELETE /v2/transcript/{id}` and record the HTTP status.
- A rejected submit (4xx) is a row, not a crash, so one bad model name does not hide the other result.
- Prints a Markdown table. Never prints the key, the transcript text, or the request headers.
- Uses `httpx.Client` (synchronous; no async needed for a one-off script).

### Tests: `backend/tests/test_assemblyai_probe.py`

Using `httpx.MockTransport`:

- Submit body contains `audio_url`, `speech_models`, and `speaker_labels: true`; the auth header carries the key.
- Polling stops on `completed` and on `error`.
- The millisecond check passes for millisecond data and fails for seconds data.
- A 400 on submit becomes a failed row.
- The transcript is deleted after completion.
- The key never appears in printed output; the dry run sends no request.

### Docs and config

- `docs/integrations/assemblyai.md`: sections for documented facts, the live result (date, who ran it), key arrangement (one shared team key in each member's local `backend/.dev.vars`, never committed or pasted in chat/issues; rotation as agreed), and open questions.
- `backend/.dev.vars.example`: new on `main`; `ASSEMBLYAI_API_KEY=` with a one-line comment. PR #11 (ARC) adds the same file, so whichever merges second resolves a small conflict.
- Memory bank: `decisions-and-open-questions.md` records the key agreement with source and date, and the model-name finding; `progress.md` and `active-context.md` record the probe and docs.

## Open decisions and risks

- Open decision: may real student recordings go to AssemblyAI? Options: instructor/VT privacy office approves; synthetic or mock-exam audio only. Interim behavior: synthetic audio only.
- Open decision: retention setting for the account. Options: 1 day plus delete after storing the transcript; keep the 30-day default. Interim behavior: the probe deletes its own transcripts; the dashboard setting is unchanged until the team decides.
- Risk (unverified): the terms' "personal, non-transferable" license and §2.4(h) may not allow sharing one key across the team or rotating free accounts to extend credit. The terms do not address this explicitly.
- Risk (unverified): the training opt-out may be unavailable on the free plan.
- Dependency: AssemblyAI fetching a pre-signed R2 URL needs R2 credentials and the upload flow (task 9.2, PR #10). Owner: whoever implements transcription and upload.
- Not in scope: worker integration, a reusable client module, deployed Worker secret, webhook handling, spending alerts.

## Verification

- `uv run pytest` in `backend/` passes, including the new tests.
- One live run with the shared key, authorized by the key owner, recorded in the docs page. It spends about $0.04 of credit (two transcriptions of the 282-second sample).
