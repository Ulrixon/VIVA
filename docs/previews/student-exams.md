# Task 8.4 — My Exams visual review

This preview reuses the real `StudentExamsPage.tsx` with **synthetic, in-memory responses**. It is not a real student login or proof of hosted exam eligibility. The proposed response contract still needs Rahil/Anil's approval; the real uppercase endpoint and hosted two-student/empty-account acceptance remain pending. See the [API handoff](../api/student-exams.md).

## Open and try it

The draft PR description links its hosted `/previews/student-exams/` entry after the **Deploy frontend** run succeeds. Locally, run `npm ci` and `npm run dev` in `frontend/`, then open `http://localhost:5173/previews/student-exams/`; that independent entry needs no `.env` or login.

Choose Student A or B to see different eligible lists and their own active submission state for the shared exam. Choose the no-exams account for a successful empty response. Try slow loading, fail-once/retry, unavailable/forbidden and invalid wrong-account/unpublished responses. Switching accounts while loading must not display the previous student's exams. Refresh resets the synthetic state. No real Auth, external API, database or browser-storage calls occur in this entry.

The actual signed-in page lives at `/student` and uses the existing Supabase session for `GET /Exams`; it never falls back to samples when the endpoint fails. Processing labels do not assert final submission, grant re-upload permission or unlock feedback.

## Browser captures

Captured October 15, 2026 from the actual local sample entry using Chromium, `en-US` and `America/New_York`: desktop at 1280px, mobile at 375px. The preview is also interaction-tested at 320px. All displayed accounts/exams are explicitly synthetic. These are browser screenshots, not generated artwork or a claim of Figma fidelity.

![My Exams desktop sample with titles, deadlines and submission states](student-exams-desktop.png)

<details>
<summary>Mobile view</summary>

![My Exams mobile sample](student-exams-mobile.png)

</details>

![Successful no-exams account](student-exams-empty.png)

![Service failure with explicit retry, not an empty list](student-exams-error.png)

## Build isolation and release boundary

Source PNGs live here, outside `frontend/public/`. Only Node build flag `VIVA_STUDENT_EXAMS_PREVIEW=true` emits the extra HTML/provider and `previews/student-exams/screenshots/{desktop,mobile,empty,error}.png`. Pages enables it only for PR artifacts; the artifact guard requires every capture in a preview build and rejects the entire directory and sample-code markers in an ordinary production build. Settings and student-list preview flags remain independent.

Publishing this draft PR/preview does not merge it, deploy backend code, install SQL, alter cloud secrets/resources or create hosted student accounts. Green frontend CI and screenshots cannot close the real backend eligibility gate.
