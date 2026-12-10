# VIVA development infrastructure

Terraform manages the Cloudflare resource definitions and the existing VIVA Supabase project. GitHub Actions uploads the Pages application and API Worker. Transcription and ARC grading run on CS Launch. [Development site](https://viva-dev.pages.dev/) · [API health](https://viva-dev-api.cchengshun.workers.dev/health)

| Resource | Configuration and release owner |
| --- | --- |
| Pages | `viva-dev` is a Direct Upload project with production branch `main`. The [frontend workflow](../../.github/workflows/deploy-frontend.yml) builds the site and publishes the main deployment or an eligible PR preview. |
| Python API Worker | Terraform declares the `viva-dev-api` record. [Wrangler](../../backend/wrangler.jsonc) owns code, bindings, endpoint and observability. Terraform ignores changes to the API record's subdomain and observability fields. [Backend workflow](../../.github/workflows/backend-deploy.yml) |
| R2 | Private Standard buckets `viva-dev-recordings` and `viva-dev-reports`. The `enam` location is a placement hint. See the browser rules below. |
| Supabase | The existing VIVA project in `us-east-2` is imported by project reference. Database functions, migrations, seed data and application secrets are managed separately. [Database instructions](../../database/README.md) |
| Background workers | The transcription Worker record, queue and dead-letter queue remain in Terraform. Keep `enable_transcription_consumer` at its default `false` for the current architecture. The active [transcriber](../../services/transcriber/README.md) and [grader](../../services/grader/README.md) poll the API from Kubernetes. |

## Validate locally

Use Terraform 1.8 or newer within the 1.x series. From the repository root, run the same checks as [Terraform validation CI](../../.github/workflows/terraform-validation.yml):

```sh
cd infra/terraform
terraform fmt -check -recursive -no-color
terraform init -backend=false -input=false -lockfile=readonly -no-color
terraform validate -no-color
```

Initialization downloads the pinned providers and needs network access or a populated provider cache. Validation needs no cloud credentials or live Terraform state. CI runs on changes under this directory or to the workflow itself.

## Plan or apply infrastructure changes

Use the existing environment's authoritative state. A fresh clone has no state for the existing resources. Recover the shared state or import and reconcile the resource records before planning an apply. The buckets and Supabase project have `prevent_destroy` guards. Keep state, plans, local variable files and credentials out of Git. The Supabase project's database-password placeholder is ignored after import.

The Node.js wrapper reads the repository-root, Git-ignored `.env` and maps `Cloudflare_API_Token` and `Supabase_Key` to the provider variables. It also recognizes `CLOUDFLARE_API_TOKEN` and `SUPABASE_ACCESS_TOKEN` from the environment, but still opens the root `.env` file. Use Node.js 20 or newer. The supplied [variable example](terraform.tfvars.example) contains the development account, organization and project identifiers. The Cloudflare token needs access to the resources being managed (Pages, Workers Scripts, Queues and R2 storage). The Supabase personal access token needs access to the existing project. R2 must already be enabled on the account.

From `infra/terraform/`:

```sh
node run.mjs init
node run.mjs plan -var-file=terraform.tfvars.example -out=dev.tfplan
```

Inspect the proposed actions, including any provider drift. To apply the exact reviewed plan and see the resulting resource names:

```sh
node run.mjs apply dev.tfplan
node run.mjs output
```

## Browser uploads and playback

Both buckets allow the main Pages origin, its preview subdomains and `http://localhost:5173`. The upload rule permits `PUT` with `Content-Type` and exposes `ETag`. Recordings also permit `If-None-Match` for create-only per-question uploads. The viewing rule permits `GET` and `HEAD` with the `Range` header and exposes the content, range and ETag response headers. See [main.tf](main.tf) for the complete rules.

If a browser keeps retrying an upload, inspect the failing network request. An OPTIONS failure points to the actual bucket's origin, method or header policy. A failed signed PUT or a failed API verification has a different cause. Compare the deployed bucket rules and the request with the [student submission guide](../../docs/frontend/student-cloud-submission.md). Public bucket access is unnecessary.

## Optional operator utilities

- **Database login check.** [provision-db-probe.py](provision-db-probe.py) provisions or reuses a narrowly scoped `viva_native_probe` login, then tests the Supabase session pooler on port 5432. From the repository root run `python3 infra/terraform/provision-db-probe.py` with Python, `psycopg2` and Supabase management access. The credential is saved under `~/.local/share/viva/`; if the role exists but the saved credential is missing the script refuses to rotate it. Set `SUPABASE_DB_CA_CERT` to the project's CA certificate to use `verify-full`. This role is for connection checks, not migrations.
- **Billing alerts.** From this directory, `node create-budget-alert.mjs` reconciles the account-wide $1, $5 and $10 USD usage notifications for the recipient in the script. It requires Cloudflare Notifications Write access. Existing matching alerts are reused. These are email notifications and charges can continue after a threshold is crossed. Check actual subscriptions, usage and alert delivery in the Cloudflare billing dashboard. [Alert script](create-budget-alert.mjs) · [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/)
