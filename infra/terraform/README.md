# VIVA development infrastructure

This Terraform configuration prepares a **development** environment before GitHub Actions deploys application code. It defines two private Cloudflare R2 buckets, a Cloudflare Pages Direct Upload project, two Worker records, a transcription Queue and dead-letter Queue, and a Supabase project in `us-east-2`. As of 2026-09-25, the configuration is **not applied**; no live resource is implied by these files.

The Pages project intentionally has no Git `source` configuration. GitHub Actions will eventually build the frontend and upload its output directly. A Direct Upload project cannot later switch to Cloudflare's Git integration; changing that choice requires a new Pages project.

## Prerequisites

- Terraform 1.8 or newer and Node.js 20 or newer.
- An active Cloudflare API token scoped to account `9e218d6992d11d516d1047fae094426d`, with Pages, Workers Scripts, Queues, and Workers R2 Storage read/write permissions.
- A Supabase personal access token authorized to create projects in organization slug `yrfrghuietftrkeiodvj`.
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

Inspect the plan and confirm it contains only the intended development resources before `apply`. The example variables contain the non-secret account and organization identifiers provided for this environment. The defaults name resources `viva-dev-*`, name the Supabase project `VIVA Dev`, and choose `us-east-2` for Supabase. R2's `enam` location is only a placement hint, not a data-residency guarantee.

Terraform generates a 32-character database password. Its local state contains that secret and must be protected, backed up securely, and moved to a shared encrypted/locked backend before another person or CI runs Terraform. `.gitignore` excludes the state, plans, variable files, and provider downloads but **does not protect a copied state file**. Do not run `apply` from a fresh clone against existing resources without first connecting the same state backend or importing them. `prevent_destroy` guards the buckets and Supabase project against accidental replacement.

After successful apply, `node run.mjs output` shows non-secret resource names and IDs. `node run.mjs output -raw supabase_database_password` reveals the database password to the local terminal; store it in an approved secret manager and avoid terminal capture/logging.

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
| Create Supabase development project | Infrastructure lead (TBD) | P0 | 1–2 h | Project exists in organization `yrfrghuietftrkeiodvj`, region `us-east-2`; database password is stored securely. |
| Connect and test queue consumer | Backend lead (TBD) | P1 | 1–2 h after handler | Test job is processed by deployed Worker; failures retry and reach the dead-letter Queue after the configured limit. |

Estimates cover implementation/verification only and exclude account approval, billing setup, and application-code development. Assign named owners before treating this as a delivery schedule.

## References

- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Cloudflare Terraform best practices](https://developers.cloudflare.com/terraform/advanced-topics/best-practices/)
- [Supabase Terraform provider guide](https://supabase.com/docs/guides/deployment/terraform)
- [Supabase available regions](https://supabase.com/docs/guides/platform/regions)
- [Terraform sensitive state guidance](https://developer.hashicorp.com/terraform/language/manage-sensitive-data)
