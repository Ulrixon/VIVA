# ARC Transcript Decision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record whether real people's transcripts may be sent to VT ARC as an open decision with an interim rule, and give Rahil the question to send the instructor.

**Architecture:** Documentation only. No code: no route sends transcripts to ARC yet. Changes land on `feat/arc-llm-client` (PR #11) in worktree `.claude/worktrees/feat+arc-llm-client`.

**Tech Stack:** Markdown.

**Spec:** In-chat design, approach 1, approved by Rahil Desai on 2026-10-14. Facts it relies on: the demo uses only mock data for now; real people will probably test later (Rahil, 2026-10-14); `memory-bank/architecture.md:65` sends transcript segments, rubric criteria and sample answers to ARC on grader request; ARC logs all interactions (`docs/integrations/arc-llm.md`).

## Global Constraints

- Decision text, verbatim: `Open decision: may transcripts of real people be sent to ARC? — options: (a) only mock or synthetic content; (b) volunteer testers answering mock exams, who agreed to their answers being sent to ARC and logged there; (c) real coursework, which needs the instructor plus VT privacy approval — interim behavior: (a) only; no sessions with real testers until the instructor approves (b).`
- Attribute to sources ("per Rahil Desai, 2026-10-14"); never "the user decided".
- Record it as `Open decision:`, never `Ruling:`.
- No secrets, student data, or personal AI configuration in any changed file.

## Review Focus

1. A teammate implementing AI grading reads only `arc-llm.md`: it must state the interim rule (mock only) and link the decision entry.
2. Contradictions: `decisions-and-open-questions.md` "External confirmations needed" (privacy requirements line) and `active-context.md:114` must not read as if the question were resolved or still phrased only as "student transcripts".
3. Testers' recordings also go to AssemblyAI for transcription; this plan covers ARC only, and the entry must not imply AssemblyAI is cleared.
4. The instructor's answer arrives: the entry must say what to update (change the interim behavior, then record a dated decision).
5. Tester sessions scheduled before an answer: the interim rule says no real tester sessions; the entry must be unambiguous about that.

---

### Task 1: Record the open decision

**Files:**
- Modify: `docs/integrations/arc-llm.md:85` (the **Student data.** bullet)
- Modify: `memory-bank/decisions-and-open-questions.md` (new dated section at top; "External confirmations needed" ARC line)
- Modify: `memory-bank/active-context.md:114`

**Interfaces:**
- Produces: decisions-file section titled `## 2026-10-14 — Open decision: real people's transcripts and ARC`, which `arc-llm.md` and `active-context.md` link by name.

- [ ] **Step 1:** Add the dated section to the top of `memory-bank/decisions-and-open-questions.md`: context (mock only now, testers likely later, per Rahil Desai 2026-10-14), the Global Constraints decision text verbatim, the pending instructor question, "AssemblyAI is out of scope of this entry", and "on the instructor's answer, record a dated decision and update the interim behavior".
- [ ] **Step 2:** Rewrite the `arc-llm.md` **Student data.** bullet: the question now covers real testers, not only students; interim rule (a) only; point to the decisions entry.
- [ ] **Step 3:** In `active-context.md:114`, replace "approval to send student transcripts to ARC" with "whether real people's transcripts may go to ARC (open decision 2026-10-14; mock data only until the instructor answers)".
- [ ] **Step 4: Verify (factual and consistency review, not TDD)**

Run: `git grep -nI -e 'student transcripts' -e 'Student data' -e 'real people' -- docs/integrations/arc-llm.md memory-bank`
Expected: every hit agrees with the interim rule; no hit says the question is resolved; `git diff --name-only` lists only the three files.

- [ ] **Step 5: Commit and push**

```bash
git add docs/integrations/arc-llm.md memory-bank/decisions-and-open-questions.md memory-bank/active-context.md
git commit -m "docs: record open decision on sending real people's transcripts to ARC"
git push origin feat/arc-llm-client
```

### Task 2: Hand off the instructor question

**Files:** none.

- [ ] **Step 1:** Give Rahil the message to send the instructor: "Before VIVA has volunteer testers, may their recorded answers to mock exams be sent to VT ARC's LLM, which logs all interactions? Do testers need written consent? Does this need VT privacy review?"
- [ ] **Step 2:** Tell Rahil the triggers: the instructor's reply, or a tester session being scheduled, reopens this decision.
