# Task 11.4 — submission video preview

The [playback guide](../../frontend/submission-video.md) covers local preview, authenticated instructor/TA navigation, integration and remaining backend dependencies.

The independent `/previews/submission-video/` entry demonstrates the real Video.js player with synthetic MP4 video/audio and mocked viewing-link responses. Normal production builds exclude this entry and its media. The real `/instructor/submissions/:id` and `/grader/submissions/:id` readers call the API and never fall back to samples.

| View | Screenshot |
| --- | --- |
| Desktop player, speed controls and recovery demo | ![Synthetic desktop player](desktop.png) |
| Signed-in instructor submission reader, intercepted API | ![Synthetic instructor route](instructor-page.png) |
| Access denied stops playback and automatic requests | ![Synthetic access denied state](access-denied.png) |
| Mobile, 375px | ![Synthetic mobile player](mobile.png) |
| Narrow mobile, 320px | ![Synthetic narrow player](narrow.png) |

All screenshots use locally generated test-pattern videos, synthetic accounts and intercepted APIs. They contain no real students, recordings, credentials or signed storage URLs. They demonstrate frontend behavior rather than hosted authorization or R2 signing.

For a short presentation: play at 1.5× → seek → use a five-second viewing link → observe automatic renewal and preserved playback → pause/manual refresh → simulate network failure and retry → show terminal access denial → switch submissions. Time/seek ref controls prepare the later transcript/evidence interface without implementing that workspace.
