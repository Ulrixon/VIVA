# AssemblyAI: Access, Model, Timestamps, and Shared Key

Confirms that the team's AssemblyAI key works with the transcription settings VIVA plans to use (`memory-bank/architecture.md`, `database/viva_schema.sql`), and records how the key is held. Status: **live validation passed on 2026-10-10.** No transcription worker or client exists yet.

This page separates what AssemblyAI documents (section 1) from what VIVA observed (section 3). Observations show how the service behaved at that time; they are not AssemblyAI policy.

## 1. What AssemblyAI documents

Checked 2026-10-10. AssemblyAI changes models and terms over time, so recheck before relying on these values.

**API**

- `POST https://api.assemblyai.com/v2/transcript` with header `authorization: <key>`. Body fields VIVA uses: `audio_url`, `speech_models` (an array; the older `speech_model` is deprecated), and `speaker_labels`.
- Response: `id`, `status` (`queued`, `processing`, `completed`, `error`), `words[]` with `start`, `end`, and `speaker`, `utterances[]` (speaker turns, returned when `speaker_labels` is on), `speech_model_used`, and `audio_duration` in seconds. The reference does not state the unit of word timestamps; milliseconds is inferred from the examples. Source: [Submit transcript API reference](https://www.assemblyai.com/docs/api-reference/transcripts/submit.md).
- Transcripts can be deleted through the API. Source: [Delete transcripts](https://assemblyai.com/docs/delete-transcripts).

**Model name**

- The API reference lists `universal-3-5-pro` and `universal-2`. The [pricing page](https://www.assemblyai.com/pricing.md) gives `universal-3-pro` as the API value for "Universal-3.5 Pro". VIVA's architecture notes use `universal-3-pro`. The probe tries both names (section 3).

**Cost and free tier**

- About $0.21 per audio hour for the model, plus about $0.02 per hour for speaker labels ([pricing](https://www.assemblyai.com/pricing.md)).
- New accounts get $50 of free credit; after it is used, the account must be upgraded to keep using the API. Free accounts allow 2 members ([billing and pricing](https://assemblyai.com/docs/billing-and-pricing)).

**Data handling**

- Transcripts are kept 30 days by default and deleted automatically. The retention period can be shortened in the dashboard, down to 1 day ([data retention](https://assemblyai.com/docs/data-retention-and-model-training)).
- The [Terms of Service](https://assemblyai.com/legal/terms-of-service) (effective 2026-07-01), §4.3, allow AssemblyAI to train on customer data, with an opt-out only "to the extent applicable to Customer's pricing plan". §4.6 allows use of de-identified data for any purpose.

## 2. Probe

`backend/scripts/assemblyai_probe.py` (see the [backend README](../../backend/README.md#assemblyai-probe)):

- With no arguments it lists its checks and sends nothing.
- With `--live` it reads `ASSEMBLYAI_API_KEY` and, for each of `universal-3-5-pro` and `universal-3-pro`, transcribes AssemblyAI's public sample audio (`https://assembly.ai/wildfires.mp3`) with speaker labels, polls every 3 seconds for up to 5 minutes, and then deletes the transcript.
- It prints, per model: the model AssemblyAI reports using, the final status (with AssemblyAI's error message, cut to 80 characters, when a request is rejected or a transcript fails), audio length, word count, whether word end times are in milliseconds (every end within the audio length and the last end above one tenth of it in milliseconds), speaker count, the delete request's HTTP status, and elapsed time.
- It never prints the key, request headers, or transcript text, and sends no student data.

## 3. Live validation

**Run of 2026-10-10, 19:40 EDT**, by Rahil Desai with the team key, from `backend/scripts/assemblyai_probe.py --live`:

| Model requested | Model used | Status | Audio (s) | Words | ms timestamps | Speakers | Delete HTTP | Elapsed (s) |
| --- | --- | --- | ---: | ---: | --- | ---: | --- | ---: |
| universal-3-5-pro | universal-3-5-pro | completed | 282 | 870 | True | 2 | 200 | 20.1 |
| universal-3-pro | universal-3-pro | completed | 282 | 875 | True | 2 | 200 | 19.7 |

What this shows:

- The key works, and the API accepts both model names. Each is reported back unchanged as `speech_model_used`, and the word counts differ slightly (870 and 875), so the two names may not be aliases for one model.
- Word end times are in milliseconds, matching `database/viva_schema.sql`.
- Speaker labels returned two speakers for the two-person sample.
- Deleting a completed transcript returned HTTP 200. Whether the data is gone was not re-checked.
- AssemblyAI fetched the sample audio URL, which redirects (HTTP 302).
- The run transcribed about 9.4 minutes of audio, roughly $0.04 of credit at the documented prices.

What it does not show: pre-signed R2 URLs, long recordings, concurrency or rate limits, diarization quality on real exam audio, or behavior with student data.

## 4. Key arrangement

Team agreement, 2026-10-10:

- The team shares one AssemblyAI API key on the free tier ($50 credit). The current key is on Rahil Desai's account.
- When the credit runs out, another team member's account provides the next key.
- Each member keeps the key in their local `backend/.dev.vars` (Git-ignored; see `backend/.dev.vars.example`). Never commit it or paste it into chat, issues, or PRs.

Added in PR #11 (2026-10-18), pending team review there:

- The key is also stored as the `ASSEMBLYAI_API_KEY` GitHub Actions secret (created 2026-10-14). `.github/workflows/backend-deploy.yml` copies it to the `viva-dev-api` Worker on each backend deploy from `main`. No Worker code reads it yet; whoever implements the transcription worker should confirm this arrangement.
- After rotating a key, update the GitHub secret and run the "Backend deploy" workflow manually so the Worker gets the new value.

## 5. Open decisions, risks, and dependencies

- Open decision: may real student recordings be sent to AssemblyAI? — instructor or VT privacy office approves; or synthetic and mock-exam audio only — interim: synthetic audio only.
- Open decision: what retention setting should the account use? — 1 day plus deleting each transcript after VIVA stores it; or the 30-day default — interim: the probe deletes its own transcripts and the dashboard setting is unchanged.
- Risk (unverified): the Terms grant a "personal, non-sublicensable, non-transferable" license (§2.1) and forbid bypassing access restrictions (§2.4(h)). They do not address sharing one key within a team or rotating free accounts to extend credit. Nobody has asked AssemblyAI.
- Risk (unverified): the training opt-out may not be available on the free plan.
- Dependency: AssemblyAI fetching a pre-signed R2 URL needs R2 credentials and the upload flow (task 9.2, PR #10) — whoever implements upload and transcription.
- Cloudflare budget alerts do not cover AssemblyAI. Usage is visible only in the AssemblyAI dashboard of the account that holds the current key.
