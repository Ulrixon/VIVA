# Task 13.1 — ARC grading prompt (Rahil Desai)

## 2026-11-18
- `backend/src/llm/grading.py`: `build_request` (rubric, questions, all transcript lines; cite only student lines) and `check_reply` (one Suggestion per criterion; any fault fails all with a reason code). Design: `docs/superpowers/specs/2026-11-18-arc-grading-prompt-design.md`.
- Live synthetic demo on the VT VPN (`backend/scripts/arc_grade_demo.py`): 4/4 ok, injection line ignored, ~52 s.
- Tests: backend 1360 passed locally. Not pushed; no deploy.
- Decision (Rahil Desai): the deployed ARC call runs in a CS Launch grading worker that pulls jobs, like the transcriber. Reason: ARC returns 403 off the VT network; a CS Launch pod reached ARC (401 without a key) on 2026-11-18.
- Decision (Rahil Desai): real transcripts may be sent to ARC. This supersedes the 2026-10-14 synthetic-only interim rule. Committed fixtures stay synthetic.
- Open decision: who may start preliminary grading (13.2) — interim: course instructor and assigned TAs.
- Dependency: 13.3 input shape (cited IDs as `transcript_segments.id` strings) — Anil Kommineni.
