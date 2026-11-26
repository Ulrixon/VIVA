# Grading Worker Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run `services/grader` on CS Launch so queued preliminary-grading jobs get picked up, ARC grades them, and the grading page moves past "Preliminary grading is queued."

**Architecture:** Mirror the transcriber: a GitHub Actions workflow builds `services/grader` into a GHCR image, and a kustomize Deployment in namespace `viva-rdesai` runs it, with its secrets in a hand-made Kubernetes Secret. The API side already exists (`/internal/grading/next` and `/result`, guarded by `GRADING_WORKER_SECRET`). Only the image, the manifest and two secrets are missing.

**Tech Stack:** GitHub Actions, Docker/GHCR, Kubernetes (kustomize), Cloudflare Wrangler (secret only).

**Spec:** `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md` (line 56: "an image workflow and a Kubernetes Deployment plus Secret: a later step, needs Rahil's explicit OK"). `services/grader/README.md` has the configuration table.

## Facts checked 2026-11-22

- `viva-rdesai` runs only `whisper-worker`. Its Secrets are `ghcr-pull` (already the default ServiceAccount's imagePullSecret) and `whisper-worker`. It has no grader Secret.
- `viva-dev-api` Worker secrets: `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `SUPABASE_SECRET_KEY`, `TRANSCRIPTION_WORKER_SECRET`, `UPLOAD_TOKEN_SECRET`. **`GRADING_WORKER_SECRET` is missing**, so even a running worker would get 503 `worker_auth_unavailable` (`docs/api/grading-jobs-contract.md:34`).
- The API's claim lease is 600 s (`backend/src/services/grading_jobs.py:19`), which is longer than the worker's 180 s ARC wait. The spec requires that.

## Global Constraints

- `ARC_API_KEY` and `GRADING_WORKER_SECRET` come only from a Kubernetes Secret, never from the image, a commit, a log or a terminal echo.
- `GRADING_WORKER_SECRET` must differ from `TRANSCRIPTION_WORKER_SECRET`.
- `VIVA_API_URL` = `https://viva-dev-api.cchengshun.workers.dev` (the same as whisper-worker).
- Run as non-root, UID 1000, with `allowPrivilegeEscalation: false`. The Dockerfile already sets `USER 1000`.
- No `wrangler secret put`, `kubectl create secret`, `kubectl apply`, push, PR or merge without Rahil's explicit OK for that step (`CLAUDE.md`, Shared Backend Deployment). Rahil runs the secret commands himself, because the ARC key is a GitHub Actions secret and cannot be read back.
- This change touches no `backend/**` files, so merging it does not auto-deploy `viva-dev-api`.

## Review Focus

1. **Secret mismatch between the Worker and the pod:** every `/next` call returns 401. Expected: worker logs show `401` and no job changes state. Task 3 Step 4 checks the logs for this.
2. **ARC unreachable from the pod** (403 off the VT network): the job ends `failed` with `arc_http_403`, and the banner shows "Preliminary grading failed." Expected: visible, not stuck. Task 3 Step 5 reads the final state.
3. **Image pull denied** (a new private GHCR package not linked to the repo): the pod sits in `ImagePullBackOff`. The workflow's `org.opencontainers.image.source` label links the package. Task 3 Step 3 watches the rollout.
4. **Two pods during a rolling update** both poll. That is safe, because each claim takes a 600 s lease row lock. Nothing to add.
5. **Jobs queued before the deploy** (submission 71's job) should be claimed on the first poll, at most `POLL_SECONDS` (30 s) later. Task 3 Step 5.

---

### Task 1: Image workflow

**Files:**
- Create: `.github/workflows/grader-image.yml`

**Interfaces:**
- Produces: image `ghcr.io/ulrixon/viva-grader:sha-<commit>`, plus `:latest` on `main`.

- [ ] **Step 1:** Copy `.github/workflows/transcriber-image.yml` and change only these values:
  - name `Grader image`
  - paths `services/grader/**` and `.github/workflows/grader-image.yml`
  - concurrency group `grader-image-${{ github.ref }}`
  - job name `Build and push viva-grader`
  - image `ghcr.io/${GITHUB_REPOSITORY_OWNER,,}/viva-grader`
  - build context `services/grader`
  - `timeout-minutes: 15`
  - **Delete the `HF_TOKEN` env and the `--secret id=hf_token,...` flag.** The grader needs no build secret.
  - Keep the pinned checkout SHA, the source label and the latest-only-on-main logic unchanged.
- [ ] **Step 2: Validate.** Run `actionlint .github/workflows/grader-image.yml`, or `uvx --from actionlint-py actionlint ...` if it is not installed. Expected: no output.
- [ ] **Step 3: Build locally.** Run `docker build --platform linux/amd64 -t viva-grader:local services/grader`. Expected: the build succeeds. Run `cd services/grader && uv run pytest -q`. Expected: all pass.
- [ ] **Step 4: Commit.** `git add .github/workflows/grader-image.yml && git commit -m "ci(grader): build and push the grading worker image"`

### Task 2: Kubernetes manifest and README

**Files:**
- Create: `deploy/k8s/grader-worker/deployment.yaml`, `deploy/k8s/grader-worker/kustomization.yaml`
- Modify: `services/grader/README.md` (replace the "The image workflow and Kubernetes Deployment are a later step" sentence with a short Deploy section)

**Interfaces:**
- Consumes: the image name from Task 1.
- Produces: Deployment `grader-worker`, which reads Secret `grader-worker` with keys `GRADING_WORKER_SECRET` and `ARC_API_KEY`.

- [ ] **Step 1: `deployment.yaml`.** Use the same shape as `deploy/k8s/whisper-worker/deployment.yaml`, but with:
  - name and labels `grader-worker`, `replicas: 1`, and no `strategy` (the default RollingUpdate is fine, since there is no volume and claims are leased)
  - image `viva-grader`
  - `envFrom: secretRef grader-worker`
  - env `VIVA_API_URL` as in Global Constraints
  - `resources: {requests: {cpu: 100m, memory: 128Mi}, limits: {memory: 256Mi}}` (Ruling: the worker is an HTTP relay, so it needs little CPU or memory)
  - the same pod and container securityContext as whisper-worker, minus `fsGroup` and volumes
- [ ] **Step 2: `kustomization.yaml`.** List resource `deployment.yaml` only. Map image `viva-grader` to `newName: ghcr.io/ulrixon/viva-grader`, `newTag: latest`. Header comment: "The Secret "grader-worker" is created by hand (kubectl create secret) and never committed."
- [ ] **Step 3: Validate.** Run `kubectl kustomize deploy/k8s/grader-worker`. Expected: one Deployment whose image is `ghcr.io/ulrixon/viva-grader:latest`. Run `kubectl -n viva-rdesai apply -k deploy/k8s/grader-worker --dry-run=server`. Expected: `deployment.apps/grader-worker created (server dry run)`.
- [ ] **Step 4: README.** Add a Deploy section with: the workflow name, the kustomize path, and the Secret creation command from Task 3 Step 2 (with placeholder variables, never values). Also add `kubectl -n viva-rdesai apply -k deploy/k8s/grader-worker` and `kubectl -n viva-rdesai logs deploy/grader-worker`.
- [ ] **Step 5: Commit.** `git add deploy/k8s/grader-worker services/grader/README.md && git commit -m "deploy(grader): CS Launch Deployment for the grading worker"`

### Task 3: Ship, secrets, rollout (each step needs Rahil's OK)

- [ ] **Step 1: PR and merge.** Push the branch and open a PR. After review, merge it. Expected: the `Grader image` run on the merge commit succeeds, and `ghcr.io/ulrixon/viva-grader:latest` exists. Check it with `gh run list --workflow grader-image.yml -L 1` for the merge SHA.
- [ ] **Step 2: Secrets (Rahil runs this in his own terminal).** These commands never print the values:

```bash
S=$(openssl rand -hex 32)
printf %s "$S" | npx wrangler secret put GRADING_WORKER_SECRET --name viva-dev-api
printf "ARC API key: "; read -rs ARC; echo
kubectl -n viva-rdesai create secret generic grader-worker \
  --from-literal=GRADING_WORKER_SECRET="$S" --from-literal=ARC_API_KEY="$ARC"
unset S ARC
```

  Expected: `GRADING_WORKER_SECRET` appears in `wrangler secret list --name viva-dev-api` (names only), and `kubectl -n viva-rdesai get secret grader-worker` exists.
- [ ] **Step 3: Apply.** Run `kubectl -n viva-rdesai apply -k deploy/k8s/grader-worker && kubectl -n viva-rdesai rollout status deploy/grader-worker --timeout=180s`. Expected: `successfully rolled out`.
- [ ] **Step 4: Logs.** Run `kubectl -n viva-rdesai logs deploy/grader-worker --tail=50`. Expected: polling lines with no `401`, `503` or start-up error. On a `401`, recheck that the two secrets match before anything else.
- [ ] **Step 5: End to end.** Reload the grading workspace for submission 71. Expected: within about 30 s the banner leaves "queued", then shows "Preliminary grading finished." or a failed reason (record which). Logs show that job ID and an elapsed time.

## Proposed after rollout (approval needed)

- Update `memory-bank/active-context.md` and `memory-bank/progress.md`: the grading worker is deployed on CS Launch, and `GRADING_WORKER_SECRET` is set on `viva-dev-api`. Bundle the update into the Task 1–2 PR per the docs-in-feature-PR preference, or apply it after Step 5 once the rollout is confirmed.
