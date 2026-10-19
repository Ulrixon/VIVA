# Task 14.1 — Push-to-talk capture

Branch `feat/task-14-1-push-to-talk` starts from current main `f21cee1` (October 19), preserving My Exams, existing review previews and the backend refactor. The earlier speech work is preserved on `feat/push-to-talk-speech` at `71ec4d8`. Main still has no production grader screen; the user previously confirmed no integration branch was available. This task supplies a reusable hook/control and a separate grader-input review preview, not a fabricated grading API or production integration.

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

October 19 checks on the updated main base passed: **809 frontend tests (99 speech-specific), 264 backend tests and 29 SQL tests — 1,102 total**, plus lint/typecheck, normal-production exclusion, speech-only inclusion with the other three previews excluded, and all-four-preview inclusion guards. Existing App/auth/My Exams/backend/SQL/infra/dependencies are unchanged from main. Pages adds the speech entry, screenshots, artifact check and summary link only for PR builds. SQL tests use single-connection PGlite/PG18.6/WASM, not hosted database or concurrency proof; one preexisting Starlette warning remains. Recognition tests use deterministic native-shaped fakes, not microphone audio or the vendor service. MDN's support, stop/abort and result semantics were rechecked October 19.

Compiled Chromium checks passed 20 deterministic assertion steps with standard, prefixed and missing recognition APIs: held pointer/keyboard input, interim replacement and late final words, explicit insertion without changing typed notes/scores, errors/permission fallback, repeat/modifier/composition guards, focus/page/capture cancellation, delayed-start and stale callbacks, and 1280/375/320px layouts. Fake speech never opened a microphone or sent external requests; no page errors occurred. Existing settings, roster and My Exams previews passed regression checks too. Synthetic desktop/mobile captures were visually checked. These results do not replace the real-microphone checklist below.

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

## Pull-request preview and captures

Open [PR #29](https://github.com/Ulrixon/VIVA/pull/29)'s [hosted speech-capture preview](https://pr-29.viva-dev.pages.dev/previews/speech-capture/). Verified October 19 on implementation head `3d6c624`: backend/frontend CI and Pages deployment passed; hosted speech checks passed all 20 synthetic assertion steps at 1280/375/320px with no real microphone, external requests or page errors. All three hosted PNGs returned 200/image/png and matched these source captures byte-for-byte. GitHub reported no merge conflict against `f21cee1`; Anil and Wei-Ju were requested, with approval still required. Documentation-only follow-up heads need their own CI/read-back; these dated checks do not establish real speech accuracy or grader integration.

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
