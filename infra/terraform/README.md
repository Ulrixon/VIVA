# VIVA development infrastructure

This Terraform configuration prepares a **development** environment before GitHub Actions deploys application code. It defines two private Cloudflare R2 buckets, a Cloudflare Pages Direct Upload project, two Worker records, and a transcription Queue and dead-letter Queue. It also **imports the existing `VIVA` Supabase project** in `us-east-2`; it does not create a second project.

Status on 2026-10-01: the existing Supabase project is imported and all seven Cloudflare foundation resources are provisioned through manual Terraform work. The frontend shell and the reviewed FastAPI health backend from `main` are **manually deployed**, not deployed by GitHub Actions. Live Pages/API checks and a native database login succeeded. The API routing/log ownership conflict was fixed in configuration, after which Terraform authenticated both providers and reported **no changes**. The transcription Worker remains undeployed, with no queue consumer or Actions deploy jobs; VIVA is not yet a functional exam application. The API-managed $1/$5/$10 alerts were read back as enabled and are informational only.

| Resource | Name or reference | Verified status |
| --- | --- | --- |
| Cloudflare Pages Direct Upload | `viva-dev` / `https://viva-dev.pages.dev` | Frontend shell deployed manually on 2026-09-29; production HTTP 200 |
| API Worker | `viva-dev-api` / `https://viva-dev-api.cchengshun.workers.dev` | Manually deployed task-1.3 FastAPI scaffold; `/health` HTTP 200 with version `2e842aa`, unknown route JSON 404 |
| Transcription Worker record | `viva-dev-transcription` | Exists; no queue handler deployed |
| Transcription Queue and dead-letter Queue | `viva-dev-transcription`, `viva-dev-transcription-dlq` | Exist; consumer intentionally absent |
| Private R2 buckets | `viva-dev-recordings`, `viva-dev-reports` | Exist; `r2.dev` disabled and no custom domains. Browser-upload CORS (task 9.1: `PUT` from Pages, its previews and `localhost:5173`) is declared in `main.tf`. On 2026-10-27 the same rule was set on both buckets with `wrangler r2 bucket cors set`, with the agreement of Cheng-Shun Chuang (state holder); Terraform state does not record it yet, so the state holder's next `apply` writes the same rule. On 2026-11-08 `main.tf` added a second rule, `browser-view` (`GET`/`HEAD` from the same origins, `Range` allowed, range headers exposed), because the Video.js player loads signed viewing links with `crossorigin="anonymous"` and report downloads use `fetch`. Anil Kommineni set both rules on both buckets the same day through the R2 S3 API; Terraform state does not record it yet, so the next `apply` should write the same configuration |
| Supabase project | `mrfgptvywxcdxqyczxwh` | Existing `VIVA` project imported without changes |
| Postgres connection-check login | `viva_native_probe` | Native TLS PostgreSQL connection verified through the session pooler; no application-data grants |
| Cloudflare budget alerts | `$1`, `$5`, `$10` to `cchengshun@vt.edu` | Enabled, API-managed policies; IDs below |

The Pages project intentionally has no Git `source` configuration. GitHub Actions will eventually build the frontend and upload its output directly. A Direct Upload project cannot later switch to Cloudflare's Git integration; changing that choice requires a new Pages project.

## Prerequisites

- Terraform 1.8 or newer and Node.js 20 or newer.
- An active Cloudflare API token scoped to account `9e218d6992d11d516d1047fae094426d`, with **Pages Write, Workers Scripts Edit/Write, Queues Edit/Write, and Workers R2 Storage Edit/Write** permissions. Add **Notifications Write** for the budget alert. Read-only access is insufficient.
- A Supabase personal access token authorized to read the existing project in organization slug `yrfrghuietftrkeiodvj`.
- R2 enabled for the Cloudflare account in the dashboard. Cloudflare reports `10042 NotEntitled` until the account has access to R2; this may require accepting billing terms.
- Review the accounts' billing, service quotas, and data-handling approvals before applying. Use synthetic student data only.

Put the tokens in the repository-root, Git-ignored `.env` file using the existing names:

```dotenv
Cloudflare_API_Token=replace-me
Supabase_Key=replace-me
```

Do not put tokens in `*.tf`, `*.tfvars.example`, shell history, GitHub, or chat. `run.mjs` reads `.env` as plain data and maps those names to the providers' `CLOUDFLARE_API_TOKEN` and `SUPABASE_ACCESS_TOKEN` environment variables. It never prints token values.

## Review and apply

From this directory:

```bash
node run.mjs init
node run.mjs validate
node run.mjs plan -var-file=terraform.tfvars.example
node run.mjs apply -var-file=terraform.tfvars.example
```

For future changes, inspect the plan and confirm it contains only intended actions before `apply`. The example variables contain the non-secret account, organization, and existing-project identifiers. Cloudflare resources use `viva-dev-*` names. R2's `enam` location is only a placement hint, not a data-residency guarantee.

The existing Supabase database password is **not** known or changed by this configuration. Its `database_password` value in Terraform is an unused import placeholder, ignored on future plans. Local Terraform state can contain sensitive project metadata and must be protected, backed up securely, and moved to a shared encrypted/locked backend before another person or CI runs Terraform. `.gitignore` excludes the state, plans, variable files, and provider downloads but **does not protect a copied state file**. The authoritative state currently exists only in this local checkout. **Do not run `apply` from a fresh clone** against these existing resources without first connecting the same state backend or importing all resources. `prevent_destroy` guards the buckets and Supabase project against accidental replacement.

After successful apply, `node run.mjs output` shows non-secret resource names and IDs. It does not output the existing Supabase database password.

## Terraform validation CI

[Terraform validation](../../.github/workflows/terraform-validation.yml) runs for pull requests targeting `main` and pushes to `main` that change `infra/terraform/**` or the workflow itself. Manual dispatch is available once the workflow is on the default branch. Feature-branch pushes are checked through their PR, avoiding duplicate push/PR runs. Superseded runs are canceled and each job has a ten-minute timeout.

The `Terraform fmt and validate` job pins Terraform **1.16.4** and action commit SHAs, uses the committed provider lockfile without rewriting it, and grants only `contents: read`. It does not use `.env`, `run.mjs`, cloud tokens, saved plans, or Terraform state. It runs these commands directly from `infra/terraform`:

```bash
terraform fmt -check -recursive -no-color
terraform init -backend=false -input=false -lockfile=readonly -no-color
terraform validate -no-color
```

These commands can also be run in a fresh clone without cloud credentials. Initialization downloads locked public provider packages, with the state backend disabled. [Terraform validation](https://developer.hashicorp.com/terraform/cli/commands/validate) checks syntax, provider schemas, and internal consistency; it does **not** authenticate cloud APIs, check deployed services, run a plan/apply, or deploy application code. Existing manual provider-authentication evidence remains separate.

This change does not alter branch protection or automatically require this check. A globally required path-filtered workflow can leave unrelated PRs blocked by a skipped, pending check; use an always-triggered gate if the team later requires it repository-wide. Application test/deploy jobs and a shared-state Terraform apply workflow remain unimplemented.

## Dedicated native Postgres connection check

On 2026-09-29, `viva_native_probe` was created as a separate database **LOGIN** role using the Supabase Management API SQL endpoint. This did **not** reset the existing `postgres` password or add a database/project. The role has no superuser, role/database creation, replication, or RLS-bypass powers; it has a one-connection limit, a default read-only transaction setting, and no explicit table grants. A read-back showed no `CREATE` privilege on the database or `public` schema and no usage on `auth` or `storage`. The default read-only setting is an accident guard, **not** a substitute for actual object grants and RLS. This is a connection-check account, **not** an application, migration, or CI service account.

The non-secret connection parameters are:

| Parameter | Value |
| --- | --- |
| Host | `aws-0-us-east-2.pooler.supabase.com` |
| Port / mode | `5432` / session pooler |
| Database | `postgres` |
| Client username | `viva_native_probe.mrfgptvywxcdxqyczxwh` |
| TLS | Required by the probe client; TLS 1.3 observed |

The direct `db.mrfgptvywxcdxqyczxwh.supabase.co:5432` endpoint resolves to IPv6, but this workspace returned `ENETUNREACH` for IPv6. The [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) recommends the IPv4 session pooler for this situation. The Python `psycopg2` client connected through that pooler and returned database `postgres` and current user `viva_native_probe`; this is a native PostgreSQL wire-protocol connection, **not** a Management API query. The script is idempotent: a second run reused the role and credential without rotation.

The randomly generated password is stored **only** in `/home/ryan/.local/share/viva/db-native-probe.json` on the Linux filesystem, with a `0700` parent directory and `0600` file permissions. It is not in Git, Terraform state, the Windows-mounted `.env`, or this README. Git-ignore is not access control: the Windows-mounted `.env` reports permissive Unix mode bits, although its NTFS ACL was not audited. Treat the new local credential file as a secret: move it into an approved password manager for handoff or backup, do not paste it into chat, and do not add it to GitHub Actions. On another machine, this same script refuses to rotate an existing role if its saved credential is absent. From the repository root, a team member with the saved credential and a Supabase Management API token can rerun the check with Python 3 and `psycopg2` installed:

```bash
python3 infra/terraform/provision-db-probe.py
```

The probe currently uses `sslmode=require`, which encrypts traffic but **does not verify the server certificate or hostname**. To make it use `verify-full`, download this project's CA certificate from Supabase **Database Settings → SSL Configuration** and set `SUPABASE_DB_CA_CERT` to the certificate path before running it. The project's server-side SSL enforcement was **off** when checked; it was not changed because enabling it can briefly reboot the database. Review both settings before any production or student-data use. See [Supabase's SSL guidance](https://supabase.com/docs/guides/platform/ssl-enforcement).

The current [Supabase Terraform provider resource list](https://supabase.com/docs/guides/deployment/terraform/reference) has no database-role resource, so this narrowly scoped role was bootstrapped outside Terraform by `provision-db-probe.py`. The script verifies a login but does not reconcile future privilege drift or rotate the password. Do not add broad grants to it. Once the real backend and schema exist, define a **separate** service identity and least-privilege grants for that workload.

## Deployment and CI/CD handoff

Terraform owns the **resource records**, not application releases. `frontend/` has a deployed shell and `backend/` has a deployed FastAPI health scaffold, merged through [PR #5](https://github.com/Ulrixon/VIVA/pull/5). `worker/` remains README-only; do not deploy a fake transcription handler. Keep deploy credentials in a secret manager. The root `.env` is local-only and its `Cloudflare_API_Token` key is **not** the `CLOUDFLARE_API_TOKEN` name Wrangler expects. Do not commit `.env` or Terraform state.

Wrangler also owns the API's endpoint, preview URLs, and logs. The API resource uses `ignore_changes = [observability, subdomain]`: without it, Terraform's defaults proposed disabling the live endpoint and logs. Terraform retains account/name/resource ownership, but does not audit or reconcile drift in those ignored objects; verify them during Wrangler releases. No apply was needed for this ownership fix; the repeat plan reported no changes. This does not remove the shared-state/import requirement for a fresh clone.

| Service | Collaborator connection | Deployment ownership / current gap |
| --- | --- | --- |
| Pages | Account `9e218d6992d11d516d1047fae094426d`, Direct Upload project `viva-dev`, production branch `main`, build output `frontend/dist` | Wrangler uploads the frontend build. The 2026-09-29 shell was uploaded manually; no Actions job exists yet. |
| API Worker | `https://viva-dev-api.cchengshun.workers.dev/health`; config `backend/wrangler.jsonc` names `viva-dev-api` | Reviewed health scaffold manually deployed; October 1 check returned build `2e842aa`. From `backend/`, use `uv sync`, `uv run pytest`, then `scripts/deploy.sh` for a future approved release. Run the task-specific pre-PR check per the backend README. Feature routes and an Actions deploy job remain future work. |
| Transcription Worker / Queue | Worker record `viva-dev-transcription`; Queues `viva-dev-transcription` and `viva-dev-transcription-dlq` | Handler and tests must precede Wrangler deployment. Terraform's `enable_transcription_consumer` remains `false`; coordinate ownership of Queue consumer settings before enabling it. |
| R2 | Private buckets `viva-dev-recordings` and `viva-dev-reports` | Bind only the required bucket to trusted Worker code through its Wrangler configuration. Do not publish a bucket or put an R2 write credential in browser code. |
| Supabase | Project ref `mrfgptvywxcdxqyczxwh`, URL `https://mrfgptvywxcdxqyczxwh.supabase.co`; connection-check role described above | Use the project's publishable key with frontend Data APIs **only after** Auth/RLS policies are designed and tested. Obtain an appropriate connection string and distinct service credentials for server code/migrations. The local `Supabase_Key`/`SUPABASE_ACCESS_TOKEN` is a Management API credential for Terraform, **not** a frontend or Postgres password. Do not deploy the probe login as an app account. |

To reproduce the manual frontend release from a reviewed `main` commit, install Node.js and Wrangler, then run from the repository root after supplying `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` securely in your environment:

```bash
npm ci --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
npx wrangler pages deploy frontend/dist --project-name=viva-dev --branch=main
```

Use `--branch=<feature-branch>` for a preview; do not mark unreviewed feature code as `main`. Cloudflare's [Direct Upload CI guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/) shows the same deployment command and the official `cloudflare/wrangler-action@v4`. On 2026-09-29, this manual production deployment used frontend source from `main` commit `178146fc1e6cc8861383166c59d3564502944343`; Cloudflare reported deployment `ea9d3d88-4508-43a4-ab69-b6c417c57f11` at `https://ea9d3d88.viva-dev.pages.dev`. Both that URL and `https://viva-dev.pages.dev` returned HTTP 200; the live bundle contained the VIVA app-shell text. A transient HTTP 522 on the production alias immediately after upload resolved on retry.

For the future GitHub Actions deployment workflow, create a **dedicated, account-scoped Pages Edit token** and store it as Actions secret `CLOUDFLARE_API_TOKEN`; store the account ID as `CLOUDFLARE_ACCOUNT_ID` (secret or repository variable). On a protected `main` push, check out source, use the supported Node version, run `npm ci --prefix frontend`, lint and build, then invoke `cloudflare/wrangler-action@v4` with `command: pages deploy frontend/dist --project-name=viva-dev`. Pull requests should build/test without deployment credentials. Never expose deployment secrets to untrusted PR code. Add a separate least-privilege Workers token and an API job using the committed backend deploy script (which runs `uv run pywrangler deploy` with the backend build version), then smoke-check the published health URL. Install Python 3.13+, Node 22+, and uv for that Python job. The [Workers GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) describes the CI credential setup. Only the credential-free Terraform validation workflow exists; application deployment workflows are still pending. Limit future R2/Queue bindings and third-party secrets to the Worker that needs them; add a transcription deploy job only after its handler exists.

Do **not** add a Terraform apply job yet. Its state is local to this checkout; first migrate to an encrypted, locked shared backend and agree on state ownership. The Pages/Workers deployment tokens should not be reused as the broad infrastructure-management token. Review provider permissions and `terraform plan` in a PR before any approved apply.

### Final infrastructure acceptance status (2026-10-01)

| User requirement | Evidence | Result |
| --- | --- | --- |
| Hosted Supabase/Postgres connection | Existing `VIVA` project is healthy. Dedicated `viva_native_probe` logged in with a native `psycopg2` client through the IPv4 session pooler, returned database `postgres` and current user `viva_native_probe`, and negotiated TLS 1.3. Direct IPv6 connectivity was unavailable in this workspace. | **Verified for native client via pooler** |
| Pages and Workers before GitHub Actions | Pages frontend shell and reviewed API health scaffold manually deployed. Live checks returned Pages 200, API `/health` 200 with version `2e842aa`, and unknown-route JSON 404. No GitHub Actions deploy jobs exist; transcription remains undeployed. | **Manual hosting verified; deploy-job clause pending** |
| Terraform access | Normal plan refreshed Cloudflare and Supabase and exited 0 with no changes, without printing tokens. | **Verified** |
| Private R2 | `viva-dev-recordings` managed `r2.dev` URL disabled, no custom domains; anonymous GET to its managed URL returned HTTP 401. | **Verified** |

On 2026-09-30, the user requested a cloud-services PR to `main` for review now, superseding the earlier instruction to wait before opening it. [PR #4](https://github.com/Ulrixon/VIVA/pull/4) is open with teammate review requests. The table remains the task-completion criteria: opening a PR does **not** make the pending Worker/deploy-job row pass. A frontend shell alone does not satisfy the Worker requirement. No cloud changes or additional deployments are part of opening this review.

## Minimum-cost configuration and limits

The 2026-09-25 live account audit found the existing Supabase organization on the **Free** plan, its sole `VIVA` project on **Nano** compute, and **no selected project add-ons**. Nano is the smallest Free-plan compute size; Terraform imports the existing project without resizing it. Supabase's Pro-plan Spend Cap does not apply to Free organizations. [Supabase pricing](https://supabase.com/pricing) and [cost controls](https://supabase.com/docs/guides/platform/cost-control) explain the distinction.

Cloudflare's account subscription API returned only an R2 subscription with a **$0 base price** and no Workers Paid subscription at the 2026-09-25 audit. Both R2 buckets use **Standard** storage (the class eligible for R2's monthly free tier). October 1 checks confirmed private buckets with managed public domains disabled and no custom domains, and both Queues still had **zero producers and zero consumers**. Free-plan queue retention was 24 hours at the prior audit. Pages and the API health scaffold now have manual releases; transcription remains undeployed. The billable-usage API returned no rows at the earlier audit time; that is a snapshot, not a guarantee of a $0 invoice. [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) remain the sources of truth for current allowances and charges.

Terraform keeps the transcription consumer disabled by default. If enabled later, its maximum concurrency is **one** until real workload and third-party transcription costs are measured. This limits simultaneous processing, **not** total queue writes or monthly spend, and an overloaded queue can lose messages after its 24-hour retention. Do not upgrade Supabase or Workers, attach producers/consumers, turn on Pages Functions, or deploy upload/transcription code without a cost review. Define per-upload size and frequency limits, authentication, rate limits, and a recording retention policy before handling real submissions. Those application controls are not implemented in the deployed health scaffold.

Cloudflare has no hard account spending cap in this setup: R2 can incur usage charges above its free tier, and budget emails can arrive after costs accrue. Review **Manage Account → Billing → Billable Usage** and **Subscriptions** regularly. Supabase's Free plan avoids usage overage charges, but service restrictions apply above its quotas. Cloudflare alerts do not cover future AssemblyAI or AI-provider bills; those integrations need their own limits and alerts before activation. [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) are notifications only.

## Billing alerts (Cloudflare API, outside Terraform)

The user approved an account-wide budget warning at **$1 USD** to **cchengshun@vt.edu**. Additional escalation warnings at **$5** and **$10** use the same recipient. The installed Cloudflare Terraform provider does not model `billing_budget_alert` or its `total_spend_dollars` filter, so these policies are managed through Cloudflare's API. With a token granting Notifications Write, run:

```bash
node create-budget-alert.mjs
```

The command checks for each existing matching alert before creating one; it will not overwrite a same-named policy with different settings. It does not print the API token. On 2026-09-25, it verified the existing $1 policy and created the $5 and $10 policies. A second run confirmed all three without creating duplicates.

| Threshold | Policy ID |
| --- | --- |
| $1 | `d4855e8665ed4af6a1765d1b5190aea6` |
| $5 | `d77ca9455520464caec1cda845902cbd` |
| $10 | `31c49b6615254b4f97318611157a1591` |

Cloudflare checks account-wide **usage-based** spend and sends a notification after a threshold is crossed in a billing cycle, then resets the alert for the next cycle. Simultaneous thresholds can be deduplicated into fewer emails. The cycle may not start on the first day of a calendar month. Alerts are informational, evaluated daily, can be delayed, do **not** pause services or cap charges, and exclude recurring subscription fees. See [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) and the [billing alert rollout notes](https://developers.cloudflare.com/changelog/post/2026-04-13-billable-usage-dashboard-and-budget-alerts/).

## What this does not deploy

- Terraform does not upload application releases. The Pages shell and reviewed API health scaffold have been deployed manually with Wrangler; feature API routes, database integration, and the transcription handler are not implemented.
- The transcription Queue has **no consumer by default** so jobs cannot be delivered to an empty Worker. After deploying and testing a queue handler, set `enable_transcription_consumer = true` and apply again. The configured consumer then gets up to three retries and a dead-letter Queue.
- R2 buckets have no public access. Origin-specific upload CORS is declared (task 9.1); the presigned-upload endpoints (tasks 9.3, 9.4), retention/deletion policy, and object limits still need implementation.
- Supabase schema, row-level security, Auth configuration, secrets, backups, and application integration remain separate tasks. Do not store real student data before those are complete and approved.
- GitHub Actions deployment workflows are not yet implemented; the credential-free Terraform validation workflow only checks configuration. The frontend and API health scaffold are ready for deploy-job integration, while a transcription job still requires a tested handler.

## Pre-CI task tracker

| Task | Owner | Priority | Est. implementation time | Acceptance criteria |
| --- | --- | --- | --- | --- |
| Confirm account access and secure state | Infrastructure lead (TBD) | P0 | 1–2 h | Both tokens work for the exact account/org; state backend and access controls are agreed before team use. |
| Create private R2 buckets | Infrastructure lead (TBD) | P0 | 1 h | Recordings and reports buckets exist, are private, and names appear in Terraform outputs. |
| Create Pages Direct Upload project | Infrastructure lead (TBD) | P0 | 0.5–1 h | `viva-dev` Pages project exists with `main` as production branch and no Git source; frontend shell was manually deployed on 2026-09-29. |
| Create API and transcription Worker records | Infrastructure lead (TBD) | P0 | 1 h | Both named Workers exist; API health scaffold is manually deployed, while the transcription record remains explicitly undeployed until a tested handler exists. |
| Create transcription Queue and dead-letter Queue | Infrastructure lead (TBD) | P0 | 1 h | Both queues exist; no consumer is attached before a working handler is deployed. |
| Import existing Supabase project | Infrastructure lead (TBD) | P0 | 0.5–1 h | Existing `VIVA` project in organization `yrfrghuietftrkeiodvj`, region `us-east-2`, is in Terraform state; plan shows no changes to it. |
| Create and verify $1/$5/$10 budget alerts | Infrastructure lead (TBD) | P0 | 0.5 h | Three Cloudflare policies are enabled for `cchengshun@vt.edu`; read-back confirms them; notification-only limitation is documented. |
| Audit minimum-cost tiers before deployment | Infrastructure lead (TBD) | P0 | 0.5–1 h | Supabase remains Free/Nano with no add-ons; Cloudflare has no Workers Paid subscription; R2 is Standard/private; no queue consumer exists; the Pages shell deployment and future changes trigger a cost review. |
| Connect and test queue consumer | Backend lead (TBD) | P1 | 1–2 h after handler | Test job is processed by deployed Worker; failures retry and reach the dead-letter Queue after the configured limit. |

Estimates cover implementation/verification only and exclude account approval, billing setup, and application-code development. Assign named owners before treating this as a delivery schedule.

## References

- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare Terraform best practices](https://developers.cloudflare.com/terraform/advanced-topics/best-practices/)
- [Supabase Terraform provider guide](https://supabase.com/docs/guides/deployment/terraform)
- [Supabase available regions](https://supabase.com/docs/guides/platform/regions)
- [Terraform sensitive state guidance](https://developer.hashicorp.com/terraform/language/manage-sensitive-data)
- [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) — informational email, not a spending cap; resets each billing cycle
