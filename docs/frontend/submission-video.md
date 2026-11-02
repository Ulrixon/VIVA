# Submission video playback — task 11.4

[PR #44](https://github.com/Ulrixon/VIVA/pull/44) adds a reusable Video.js player and an authenticated submission reader. It supports play/pause, seeking, volume, fullscreen and **0.5, 0.75, 1, 1.25, 1.5 and 2×** playback. The rubric workspace and synchronized transcript are separate Sprint 4 features.

## Open a submission

- Instructor: sign in → **Submissions** in the left sidebar → enter a submission ID → **Open submission**. Direct route: `/instructor/submissions/21`.
- Course TA: sign in normally and open `/grader/submissions/21`, or `/grader/submissions` to enter an ID. TA is a course role; there is no separate global `ta` login role. The backend authorizes the current account on every read. This shared reader is also subject to the contract's owning-student access rules.
- The existing instructor Builder and roster remain mounted across instructor sidebar navigation, preserving unsaved form state. Leaving submission playback disposes its player.

The page makes a real authenticated **`GET /IndividualSubmission?submission_id=21`**, with a fresh session token and no cached response. Refresh uses the same endpoint, as specified by the [submission read contract](../api/submissions-contract.md). It never substitutes sample data on an API failure.

**Backend dependency:** at the starting main commit `613fcaa`, this endpoint is documented as proposed and has no implementation in `backend/src/`. No matching open API PR was found when this task started. The frontend integration is supplied here; actual hosted instructor/TA playback remains pending Anil's endpoint, authorization and R2 signed-GET configuration. This change does not implement the endpoint, deploy a Worker, alter SQL or upload student media.

## Signed-link recovery

The player keeps the viewing URL only in memory and its media element. It requests a fresh authorized link when the current link expires during playback, when Play/seek encounters an expired paused link, or after a media network/source error. **Refresh viewing link** also replaces it explicitly.

Before replacement it saves time, speed and paused/playing state. Once the new source's metadata loads, it restores the position (clamped to the video's duration) and speed, and resumes if it was playing. If the browser blocks resuming playback, an explicit message asks the grader to press Play. A paused video stays paused. No page reload is needed.

One automatic recovery is allowed per playback failure incident. Another immediate media failure stops and offers **Retry video**. Successful playback progress permits recovery from a later incident. Requests and media loading have bounded timeouts. API **401/403** clears the source, stops recovery and asks for sign-in/access resolution. **404** and missing-video responses have clear terminal states. Network failures offer an explicit retry. A submission change or unmount cancels requests and timers, removes listeners and disposes Video.js; a late old response cannot display another student's video.

Signed URLs and API error bodies are not logged, persisted in browser storage or displayed in error messages. The player sanitizes its own Video.js error diagnostics and never attaches the application's bearer token to media requests. Signed media must support HTTPS and browser playback/range requests; configure R2 GET/HEAD CORS for the actual Pages/local origin when using anonymous cross-origin playback. Keep the bucket private.

## Local and PR preview

Run `npm ci` and `npm run dev` in `frontend/`, then open **http://localhost:5173/previews/submission-video/**. The [hosted PR preview](https://pr-44.viva-dev.pages.dev/previews/submission-video/) is available after its Pages deployment succeeds. The preview needs no account or backend and uses two small, locally generated synthetic MP4s with audible tones. Playback is genuine Video.js/native media; viewing-link responses are mocked, so this is not proof of hosted authorization or R2 signing. The small synthetic fixtures are fetched into browser object URLs because this Pages deployment returned HTTP 200 to byte-range requests and Chromium treated the HTTP fixture as non-seekable. Every mock grant gets a fresh URL, and the preview revokes its URLs on unmount. The real player still uses the signed HTTPS URL directly and requires R2 range support. The Video transfer/playback failure scenario uses deliberately invalid synthetic media to exercise bounded recovery.

For a compiled preview:

```bash
VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build
node scripts/check-submission-video-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/submission-video/**. Pages CI enables this entry only in PR artifacts; an ordinary main build excludes the demo, its fixtures and its test controls. The authenticated reader/player remain in the application, loaded on demand.

### Demonstration

1. Press Play, choose **1.5×** in the player's speed menu, and seek to approximately 7 seconds.
2. Choose **Use a 5-second viewing link**. Watch the request counter increase for the short link and again when it expires. Playback continues at the saved position and speed without a navigation or page reload.
3. Pause, then **Refresh viewing link**. The player preserves time and stays paused.
4. Select **Network failure (503)** as the next response and refresh. Select **Available video**, then **Retry video** to recover.
5. Select **Access denied (403)** and refresh. The source is cleared and request count stops. To start a new authorized demo session, choose **Available video** and unmount/mount the player. A real permission denial requires the instructor/account owner to resolve access.
6. Try missing submission and missing video, then **Next submission** to see a different synthetic video. Repeated unmount/mount leaves only one player.
7. **Read playback time** and **Seek to 00:07** demonstrate the interface prepared for transcript/evidence navigation. They do not implement synchronization.

## Integration interface

`SubmissionVideoPlayer` accepts `submissionId`, a stable `loadPlayback(submissionId, signal)` function, and an optional title. Its ref exposes:

```ts
interface SubmissionVideoPlayerHandle {
  getCurrentTime(): number
  seekTo(seconds: number): void
  refreshViewingLink(): void
}
```

`createSubmissionPlaybackApi(client).load` validates the contract's snake_case response, exact submission ID, PostgreSQL BIGINT strings, timestamps, metadata and HTTPS video link, then maps only player fields. An optional video `mime_type` may be `video/mp4` or `video/webm`; if absent the player uses a recognized URL extension or a browser-supported native-format hint to select Video.js’s HTML5 handler. The native media element still decodes the actual response Content-Type/bytes; the signed URL is neither rewritten nor probed with extra requests. Extensionless MP4 and WebM are covered by native browser checks. URLs must be playable media rather than an HTML login or download page. The adapter stores no signed links. The backend must enforce course/TA assignments, current account status and object access when issuing or refreshing every link.

Implementation follows [Video.js's official React lifecycle guidance](https://legacy.videojs.org/guides/react/), [playback options](https://legacy.videojs.org/guides/options/) and [Player API](https://docs.videojs.com/player). Browser autoplay/fullscreen availability remains subject to normal platform permissions.

## Verification

The feature passes **1,737 frontend tests**, lint, TypeScript, production/review builds and all six preview inclusion/exclusion guards. Native Chromium checks cover **13 playback groups** and **9 authenticated-route groups**, with locally generated video/audio, synthetic normal-login responses and intercepted APIs. They verify the real five-second expiry timer, all six rates, paused/playing restoration, media-error reauthorization, bounded retries, source switching, disposal, permission/missing/network states, current-token reads, sign-out and the shared TA route. Repeated submission changes retain exactly one form and player. Two additional compiled mobile groups verify pointer/keyboard seeking and volume adjustment, speed selection and fullscreen at375/320px; the controls stay available instead of being hidden by Video.js responsive defaults. No real accounts, R2 objects or backend writes were used. See the [screenshots and presentation guide](../previews/submission-video/README.md).
