# Tasks 14.1 and 14.3 — Grader voice-input controls

Branch `feat/task-14-1-push-to-talk` now integrates main `23590a4` (October 19, merged Exam Builder PR #28), preserving My Exams, the instructor Builder/course loading, shared authenticated GET/POST client and backend layers. Its original main base was `f21cee1`; earlier speech work remains preserved at `71ec4d8`. The Builder is an exam-creation form, not a grader: main still has no production grading screen. This task supplies a reusable hook/control and a separate grader-input review preview, not a fabricated grading API or production integration. All five review entries retain independent flags/guards and stay out of ordinary production artifacts.

October 21 scope addition: task **14.3** adds `VoiceCommandPreview.tsx` and a sample-command confirmation demo beside independent keyboard grading controls on the same review page. It does not implement Wei-Ju's task 14.2 parser or real grading persistence. Earlier October 19 test counts/captures below describe task 14.1 before this addition, not the new PR head.

## Use it

```tsx
const speech = useSpeechRecognition({ lang: 'en-US' })
// Own the typed grading draft in your existing screen, independently of speech.
return <PushToTalkButton speech={speech} />
```

Import the hook from `frontend/src/hooks/useSpeechRecognition.ts` and the control from `frontend/src/components/PushToTalkButton.tsx`. Keep normal notes, rubric selectors and save actions available regardless of speech support or errors. Displayed recognition is plain text, never executable grading commands. This task does not interpret scores, persist speech or submit grades.

The control supports a held primary mouse/touch/pen pointer or focused Space/Enter key; releasing requests the end of capture. Escape, lost pointer capture, focus/page loss, hiding the document, disabling the control or unmounting cancels capture. Key repeat and mixed inputs cannot start duplicate sessions. There is no automatic restart. The browser may end a recognition session early; release and press again explicitly.

Final and temporary words are displayed separately. Rebuilt result snapshots prevent repeated interim words from being appended multiple times. Ordinary release preserves finalized output; cancellation discards pending interim output, and stale recognizer callbacks cannot update a newer session. Permission/service denial, microphone failure, unavailable language, no speech and network failures show actionable messages instead of blocking typed grading. The controller guards delayed startup and finalization; these guards are implementation safeguards, not a guarantee about a browser/provider's internal capture behavior.

## Browser support and privacy

Feature detection checks standard `SpeechRecognition` and prefixed `webkitSpeechRecognition`, and declines insecure contexts. Availability does not guarantee microphone permission, service connectivity or language support. Use HTTPS or a browser-trusted localhost origin; no user-agent sniffing or permission preflight is performed.

Speech starts only from the explicit held control, not on page load. Some browser implementations send audio to the browser vendor's recognition service. A privacy notice is visible before use; only use synthetic or institution-approved content. This implementation does not promise offline/on-device recognition, add an app recording/upload endpoint, log transcripts, or store them in browser storage. Institutional review is needed before using identifiable student material with a third-party recognizer. See [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition).

Normal release calls [`stop()`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/stop) so a final result can arrive. Cancellation uses [`abort()`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/abort); a release while startup/permission is still pending cancels rather than listening later. MDN documents [replaceable interim results](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognitionEvent/results) and [recognition error codes](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognitionErrorEvent/error). No polyfill or alternative speech provider is silently installed.

## Local verification

October 21 task-14.3 checks: **938 frontend tests (72 added), 264 backend tests and 29 local SQL tests — 1,231 total**, lint and TypeScript pass. Normal-production all-five exclusion, speech-only inclusion/other-four exclusion, and all-five inclusion pass. Existing App/auth/routes/API client, speech capture, backend/SQL/infra/dependencies and workflow definitions are unchanged. Existing Vite chunk-size/Starlette warnings and PGlite limitations remain.

The compiled confirmation demo passed 11 Chromium assertion steps: propose without saving, exact action, Cancel focus, independent typing/Enter, global Escape, manual revision/target invalidation, repeated Confirm dispatched once, pending-state limits, sanitized rejection/per-target retry gate, explicit synthetic reload, invalid Dismiss/Escape, and shared Escape with held dictation. Desktop 1280/mobile 375/narrow 320 layouts have no horizontal overflow; temporary actual-UI captures were inspected. All 20 prior speech steps and Builder/settings/roster/My Exams regression scripts pass too, with no real microphone, external requests or page errors. Demo textarea/select labels use explicit associations, keeping their names stable after edits. These are synthetic frontend checks, not parser integration or real persistence. Check the current PR head's CI and Pages artifact after publication; historical green runs below do not prove this addition.

Published October 21 as `3911c2b` on [PR #29](https://github.com/Ulrixon/VIVA/pull/29): Backend tests (`39642697673`), Frontend tests (`39642697998`) and Pages (`39642697965`) passed. The [hosted confirmation section](https://pr-29.viva-dev.pages.dev/previews/speech-capture/#voice-command-confirmation) passed all 11 sample-command checks; the same deployed artifact passed all 20 synthetic speech steps at 1280/375/320px without a real microphone, external requests or page errors. Existing hosted PNGs remain200/imagepng and match source bytes. GitHub reports no merge conflicts against `23590a4`, review required, with Anil/Wei-Ju/Rahil requested; not approved or merged. This docs-only evidence follow-up needs its own current-head checks; these run IDs prove the implementation head only.

October 19 checks after integrating main `23590a4` passed: **866 frontend tests (99 speech-specific), 264 backend tests and 29 SQL tests — 1,159 total**, plus lint/typecheck, normal-production all-five exclusion, speech-only inclusion/other-four exclusion, Builder-only inclusion/other-four exclusion and all-five-preview inclusion guards. The workflow parses as valid YAML with all five PR flags, guards and summary links. Incoming App/auth/My Exams/Builder/API-client sources match main, and speech source matches the previously reviewed implementation. Backend/SQL/infra/dependencies remain unchanged. Pages adds the speech entry/captures only for PR builds. The ordinary app bundle now emits a non-blocking Vite 500 kB chunk-size warning; the existing Starlette warning and single-connection PGlite/PG18.6/WASM limitations also remain. Recognition tests use deterministic native-shaped fakes, not microphone audio or the vendor service. MDN semantics were checked October 19.

Compiled Chromium checks on the merged branch passed 20 deterministic speech steps with standard, prefixed and missing APIs: held pointer/keyboard input, interim replacement and late final words, explicit insertion without changing typed notes/scores, permission/errors, repeat/modifier/composition guards, lifecycle/capture cancellation, delayed-start/stale callbacks, and 1280/375/320px layouts. The new Builder also passed a nine-step mock regression for validation, exact two-question creation, uncertain-write draft retention and course loading/failure states. Existing settings, roster and My Exams previews passed too. No real microphone, external requests or page errors occurred in these synthetic checks; all three served speech PNGs byte-matched source. These checks do not replace real-microphone acceptance.

Controller safeguards bound startup to 15 seconds, finalization to 3 seconds and a hold's results to 1,000 segments/20,000 characters. These are local safety limits, not grading/business API rules; finalized words already received are preserved on error.

## Manual preview

Run `npm ci` and `npm run dev` in `frontend/`, then visit **http://localhost:5173/previews/speech-capture/**. That separate entry needs no `.env`, login, API or real student data. Unlike the synthetic speech events in automated tests, its talk button uses the browser's real speech service if you explicitly hold it.

1. Before allowing the microphone, type notes, enter a 0–5 sample score and save. The sample result must appear even with speech unsupported/disabled. Save is only React memory, not a proposed grade schema/API; refresh clears it.
2. In a supported browser, hold the talk button and allow microphone access. Speak a synthetic phrase, then release. Check the listening indicator stops and final recognized words appear. Repeat using focused Space/Enter.
3. Insert finalized words into notes with the explicit button. Earlier typed notes must remain; interim updates/errors must not overwrite notes or change scores. Review/edit the words before saving.
4. Deny permission, simulate unsupported speech, or disable the speech control. Verify notes, rubric score and sample save still work. No speech error should force a reload or remove the draft.
5. Test early release during a permission prompt, pointer/touch cancellation, Escape, switching tabs and navigating away. Capture must not restart by itself or insert late words into another screen.

Real microphone/service transcription needs a human test with a supported browser. Deterministic fake-recognizer tests prove lifecycle/UI behavior, not recognition accuracy, physical microphone release, vendor-network behavior or grading integration.

For a compiled local preview:

```sh
VIVA_SPEECH_CAPTURE_PREVIEW=true npm run build
node scripts/check-speech-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/speech-capture/**. Normal builds exclude this extra HTML/demo and screenshots; verify with `node scripts/check-speech-preview-build.mjs production`. Existing settings/student-list/student-exams flags remain independent.

## Task 14.3 — Confirm a proposed command

The review entry is the same page, at **`/previews/speech-capture/#voice-command-confirmation`**. Choose a synthetic answer and an injected handler outcome, then select **Propose sample increase**. The proposed score remains unchanged until **Confirm** explicitly invokes the injected callback. **Cancel** or **Escape** discards an unconfirmed proposal without calling it; simply proposing an action, changing speech text or typing elsewhere cannot confirm it. Review text is escaped plain text, not executable commands.

The sample's criterion score and notes are local React state. Successful confirmation updates only that sample score and the visible handler-call counter. Choose the rejection scenario to inspect failure handling; **Reload synthetic grade** explicitly supplies a fresh synthetic context revision before another attempt. It is not a real backend reload or evidence that a remote write rolled back. Notes stay editable. The sample score range 0–5 and object fields are demonstration choices, not an agreed grading API or parser contract.

Provisional reusable interface:

```tsx
<VoiceCommandPreview
  proposal={pendingProposal}
  contextKey={currentGradingContextKey}
  onConfirm={confirmReviewedProposal}
  onCancel={discardMatchingProposal}
/>
```

`VoiceCommandProposal` is a readonly UI-only score-change proposal: `id`, `contextKey`, `kind: 'change-criterion-score'`, `criterionId`, `criterionLabel`, `fromPoints`, `toPoints` and `maxPoints`. Keep the parent-owned pending object temporary. Use fresh proposal IDs and a trusted context key covering the acting grader, target submission, criterion and authoritative revision. The handler must use the reviewed snapshot, not silently retarget to whatever happens to be selected later. No transcript is parsed or turned into a proposal automatically here.

The component gates repeated confirmation attempts. Once Confirm has dispatched an async handler, Escape/Cancel cannot guarantee undoing that operation. Failure means its outcome must be checked before retrying; it is not a promise that nothing was written. The real owning grader must preserve per-target reconciliation/operation identity across unmounts and sessions and reload authoritative state before opening a new attempt. A local component cannot provide exactly-once persistence or backend authorization.

Malformed or mismatched proposals disable confirmation and offer local **Dismiss** or Escape without passing malformed data to either application callback. A parent disabling confirmation does not prevent cancelling a still-unconfirmed valid proposal. Escape ignores IME composition, including key code 229. The active preview listens outside its region too, so typing in independent notes does not prevent cancellation; mount one active review owner per grading context. Changing a proposal's meaning requires a fresh ID, not silently mutating a reviewed action.

Remaining integration gates: the real grader screen (the task 14.2 parser is described below), Anil's approved grading save API/authorization/revision rules, and a hosted save/reload test. This demo alone does **not** establish end-to-end saving. No parser, backend, cloud secret, schema or actual grade write is added by task 14.3.

## Task 14.2 — Parse a grading command

`frontend/src/lib/gradingCommandParser.ts` turns one typed or recognized sentence into a command for the current criterion. The three kinds match `criterion_scores.decision`:

| Command | Example sentences | Result |
| --- | --- | --- |
| accept (`accepted`) | accept · accept the suggestion · I agree · keep the AI score | `{ kind: 'accept', points }` (the AI-suggested points) |
| set score (`overridden`) | set score to 4 · give her 4 · she gets a 4 · make it 3.5 · four points · 4 out of 5 · full marks | `{ kind: 'set-score', points }` |
| add comment (`annotated`) | add comment … · add a comment saying … · comment: … · note … | `{ kind: 'add-comment', text }` |

```ts
parseGradingCommand('give her four', { maxPoints: 5, suggestedPoints: 4 })
// { ok: true, command: { kind: 'set-score', points: 4 } }
parseGradingCommand('set score to 7', { maxPoints: 5, suggestedPoints: 4 })
// { ok: false, reason: 'score-out-of-range', message: 'The score must be between 0 and 5 points.' }
```

- Scores may be digits or words ("three and a half", "two point five"), with at most two decimals. In the score position, sound-alike words common in speech recognition count as numbers: "for"/"fore" → 4, "to"/"too" → 2, "won" → 1, "ate" → 8, "oh" → 0. A lone "for" is not a score, and sound-alikes never count in the scale ("out of …") or in a comment. A sign is never part of a score: "-4" and "+4" are rejected.
- Capitalization, trailing punctuation and fillers ("okay", "um", "please") are ignored; "um", "uh" and "erm" are also ignored inside a command ("give her, um, four"). Comment text keeps its original wording; control and bidirectional-override characters are removed.
- Unknown sentences, vague agreement ("sounds good"), and two commands in one sentence ("give her 4 and add comment good") are rejected, each with a message for the grader. `accept` is rejected when the criterion has no supported AI suggestion.
- The parser is pure and fast, so a grader screen can re-run it on every edit. It never saves anything: `toScoreProposal` turns accept and set-score into the 14.3 `VoiceCommandProposal`, which still needs **Confirm**. The 14.3 panel has no comment proposal yet.
- A command applies to the criterion the grader has selected; sentences cannot name a criterion.
- A command may follow a short lead-in of up to six words ("how about give her four", "I think we should give her 3.5", "let's accept the suggestion"). A lead-in with a negation ("I don't think we should give her four") is never read as a command. A bare score counts only after lead-ins such as "how about" or "I'd say", so "I counted four" is not a score.

**AI fallback (interface only).** `resolveGradingCommand` in `gradingCommandInterpreter.ts` tries the rules first and sends only an unknown command to an injected `GradingCommandInterpreter`, with a 10-second timeout. The interpreter's answer is untrusted and passes the same `validateGradingCommand` check; the UI labels it "AI interpreted — check before confirming". The interpreter is meant to be a VIVA backend endpoint that calls a self-hosted model such as VT ARC, never the browser directly, because ARC keys are personal. The backend maps provider failures (ARC returns 403 off the VT network, timeouts, 5xx) to `unavailable`; the UI then shows "Couldn’t understand this command" plus "AI interpretation is unavailable right now, so only standard commands work". Pass `null` to switch the fallback off. No backend endpoint exists yet, and off is the right setting while the backend runs on Cloudflare.

**Tests (task 14.4).** `gradingCommandParser.test.ts` covers each command kind, every sound-alike in and out of the score position, spoken decimals, hesitations, invalid numbers (signs, `1e1`, `0x4`, over 100), and every rejection reason. Run only the parser tests with `npm test -- gradingCommand` from `frontend/`.

The demo is on the same page at **`/previews/speech-capture/#grading-command-parser`**. Type a command, pick an example, or use words recognized by the talk control above; edit the text to correct a misheard command. Choose a sample AI mode (understands a few fixed phrases, does not understand, or unavailable) to see each fallback state. The sample AI is a fixed list in the page, not a model or network call. Scores and comments are local React state.

## Pull-request preview and captures

Open [PR #29](https://github.com/Ulrixon/VIVA/pull/29)'s [hosted speech-capture preview](https://pr-29.viva-dev.pages.dev/previews/speech-capture/). Historical October 19 publication verification on `3d6c624` (before the `23590a4` main sync): backend/frontend CI and Pages passed; hosted speech checks passed all 20 synthetic steps at 1280/375/320px with no real microphone, external requests or page errors. All three hosted PNGs returned 200/image/png and byte-matched source captures. The follow-up `111aa86` was also verified before this merge. **Check the current PR head's CI/deployment status after syncing main**; earlier green runs do not prove the merged head. Anil and Wei-Ju remain requested reviewers; real speech accuracy and grader integration are not claimed.

The Pages workflow enables `VIVA_SPEECH_CAPTURE_PREVIEW=true` only for PR artifacts. After it succeeds, follow the speech link in the PR or Actions deployment summary: `https://pr-<number>.viva-dev.pages.dev/previews/speech-capture/`. The independent entry needs no login. It uses the real reusable hook/button; only explicitly holding the talk control can activate the browser's speech service. The notes/score/sample save remain React memory only, not a grading API or database write.

These October 19 Chromium captures show the actual UI with synthetic example content. A native-shaped recognizer was injected only in the screenshot/test harness to demonstrate words and a permission error; the mobile capture simulates missing browser support. That fake provider is not shipped with the preview. No real microphone, recording, student information or remote recognizer was used for the captures. They demonstrate layout and fallback behavior, not real speech accuracy or physical microphone release.

![Desktop preview with synthetic finalized words and editable keyboard inputs](../previews/speech-capture-desktop.png)

<details>
<summary>Mobile keyboard fallback without speech support</summary>

![Unsupported-browser mobile view with keyboard-only sample grading](../previews/speech-capture-mobile.png)

</details>

<details>
<summary>Microphone denial with usable typed feedback and sample save</summary>

![Permission-error preview retaining usable keyboard inputs](../previews/speech-capture-error.png)

</details>

Source PNGs are outside `frontend/public/`. Only the speech flag emits `previews/speech-capture/screenshots/{desktop,mobile,error}.png`; the preview guard requires all three PNGs and the production guard rejects the entire directory and demo-code markers. Publishing the PR preview does not merge it, enable production speech, deploy backend code, write student data or alter cloud credentials/resources. Real microphone/provider verification and production grader integration remain pending.
