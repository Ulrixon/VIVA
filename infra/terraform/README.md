# VIVA development infrastructure

This Terraform configuration prepares a **development** environment before GitHub Actions deploys application code. It defines two private Cloudflare R2 buckets, a Cloudflare Pages Direct Upload project, two Worker records, and a transcription Queue and dead-letter Queue. It also **imports the existing `VIVA` Supabase project** in `us-east-2`; it does not create a second project.

Status on 2026-09-25: the existing Supabase project was imported and all seven Cloudflare resources were created. A fresh Terraform plan reported **no changes** after provisioning. Cloudflare budget alerts at $1, $5, and $10 were created separately through the API and read back successfully. This is provisioned infrastructure, **not** a deployed application.

| Resource | Name or reference | Verified status |
| --- | --- | --- |
| Cloudflare Pages Direct Upload | `viva-dev` / `https://viva-dev.pages.dev` | Project exists; no frontend deployment |
| API Worker record | `viva-dev-api` | Exists; no API code or route deployed |
| Transcription Worker record | `viva-dev-transcription` | Exists; no queue handler deployed |
| Transcription Queue and dead-letter Queue | `viva-dev-transcription`, `viva-dev-transcription-dlq` | Exist; consumer intentionally absent |
| Private R2 buckets | `viva-dev-recordings`, `viva-dev-reports` | Exist; `r2.dev` disabled and no custom domains |
| Supabase project | `mrfgptvywxcdxqyczxwh` | Existing `VIVA` project imported without changes |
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

## Minimum-cost configuration and limits

The 2026-09-25 live account audit found the existing Supabase organization on the **Free** plan, its sole `VIVA` project on **Nano** compute, and **no selected project add-ons**. Nano is the smallest Free-plan compute size; Terraform imports the existing project without resizing it. Supabase's Pro-plan Spend Cap does not apply to Free organizations. [Supabase pricing](https://supabase.com/pricing) and [cost controls](https://supabase.com/docs/guides/platform/cost-control) explain the distinction.

Cloudflare's account subscription API returned only an R2 subscription with a **$0 base price** and no Workers Paid subscription. Both R2 buckets use **Standard** storage (the class eligible for R2's monthly free tier), remain private, and have no public domains. Both Queues have **zero producers and zero consumers** and the Free-plan 24-hour message retention. Pages has **zero deployments**, and the Worker records have no deployed code or routes. The billable-usage API returned no rows at the audit time; that is a snapshot, not a guarantee of a $0 invoice. [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) remain the sources of truth for current allowances and charges.

Terraform keeps the transcription consumer disabled by default. If enabled later, its maximum concurrency is **one** until real workload and third-party transcription costs are measured. This limits simultaneous processing, **not** total queue writes or monthly spend, and an overloaded queue can lose messages after its 24-hour retention. Do not upgrade Supabase or Workers, attach producers/consumers, turn on Pages Functions, or deploy upload/transcription code without a cost review. Define per-upload size and frequency limits, authentication, rate limits, and a recording retention policy before handling real submissions. These are application controls that cannot be enforced on the currently undeployed code.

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

- The Worker records have no API or transcription code, bindings, routes, or active endpoints. Wrangler/GitHub Actions will deploy these after implementation.
- The transcription Queue has **no consumer by default** so jobs cannot be delivered to an empty Worker. After deploying and testing a queue handler, set `enable_transcription_consumer = true` and apply again. The configured consumer then gets up to three retries and a dead-letter Queue.
- R2 buckets have no public access. Presigned-upload flow, origin-specific CORS, retention/deletion policy, object limits, and access controls still need design and implementation.
- Supabase schema, row-level security, Auth configuration, secrets, backups, and application integration remain separate tasks. Do not store real student data before those are complete and approved.
- GitHub Actions workflows are intentionally deferred until the frontend/backend code and deployment contracts exist.

## Pre-CI task tracker

| Task | Owner | Priority | Est. implementation time | Acceptance criteria |
| --- | --- | --- | --- | --- |
| Confirm account access and secure state | Infrastructure lead (TBD) | P0 | 1–2 h | Both tokens work for the exact account/org; state backend and access controls are agreed before team use. |
| Create private R2 buckets | Infrastructure lead (TBD) | P0 | 1 h | Recordings and reports buckets exist, are private, and names appear in Terraform outputs. |
| Create Pages Direct Upload project | Infrastructure lead (TBD) | P0 | 0.5–1 h | `viva-dev` Pages project exists with `main` as production branch and no Git source; no frontend is claimed deployed. |
| Create API and transcription Worker records | Infrastructure lead (TBD) | P0 | 1 h | Both named Workers exist; they are clearly marked undeployed until code and bindings are added. |
| Create transcription Queue and dead-letter Queue | Infrastructure lead (TBD) | P0 | 1 h | Both queues exist; no consumer is attached before a working handler is deployed. |
| Import existing Supabase project | Infrastructure lead (TBD) | P0 | 0.5–1 h | Existing `VIVA` project in organization `yrfrghuietftrkeiodvj`, region `us-east-2`, is in Terraform state; plan shows no changes to it. |
| Create and verify $1/$5/$10 budget alerts | Infrastructure lead (TBD) | P0 | 0.5 h | Three Cloudflare policies are enabled for `cchengshun@vt.edu`; read-back confirms them; notification-only limitation is documented. |
| Audit minimum-cost tiers before deployment | Infrastructure lead (TBD) | P0 | 0.5–1 h | Supabase remains Free/Nano with no add-ons; Cloudflare has no Workers Paid subscription; R2 is Standard/private; no queue consumer or app deployment exists; changes to these conditions trigger a cost review. |
| Connect and test queue consumer | Backend lead (TBD) | P1 | 1–2 h after handler | Test job is processed by deployed Worker; failures retry and reach the dead-letter Queue after the configured limit. |

Estimates cover implementation/verification only and exclude account approval, billing setup, and application-code development. Assign named owners before treating this as a delivery schedule.

## References

- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare Terraform best practices](https://developers.cloudflare.com/terraform/advanced-topics/best-practices/)
- [Supabase Terraform provider guide](https://supabase.com/docs/guides/deployment/terraform)
- [Supabase available regions](https://supabase.com/docs/guides/platform/regions)
- [Terraform sensitive state guidance](https://developer.hashicorp.com/terraform/language/manage-sensitive-data)
- [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) — informational email, not a spending cap; resets each billing cycle
