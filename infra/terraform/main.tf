locals {
  api_worker_name           = "${var.project_prefix}-api"
  transcription_worker_name = "${var.project_prefix}-transcription"
}

# R2 buckets are private by default. Signed upload URLs and restrictive CORS
# belong in the later application/deployment slice, once the origin is known.
resource "cloudflare_r2_bucket" "recordings" {
  account_id    = var.cloudflare_account_id
  name          = "${var.project_prefix}-recordings"
  location      = "enam"
  storage_class = "Standard"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_r2_bucket" "reports" {
  account_id    = var.cloudflare_account_id
  name          = "${var.project_prefix}-reports"
  location      = "enam"
  storage_class = "Standard"

  lifecycle {
    prevent_destroy = true
  }
}

# No source block: this is a Direct Upload project for GitHub Actions.
# Cloudflare's Git integration cannot be enabled on the same project later.
resource "cloudflare_pages_project" "frontend" {
  account_id        = var.cloudflare_account_id
  name              = var.project_prefix
  production_branch = "main"
}

# These create Worker records only; application code, bindings, and routes
# will be deployed with Wrangler after the API/consumer implementations exist.
resource "cloudflare_worker" "api" {
  account_id = var.cloudflare_account_id
  name       = local.api_worker_name
}

resource "cloudflare_worker" "transcription" {
  account_id = var.cloudflare_account_id
  name       = local.transcription_worker_name
}

resource "cloudflare_queue" "transcription" {
  account_id = var.cloudflare_account_id
  queue_name = "${var.project_prefix}-transcription"
}

resource "cloudflare_queue" "transcription_dlq" {
  account_id = var.cloudflare_account_id
  queue_name = "${var.project_prefix}-transcription-dlq"
}

# Do not deliver student-record jobs to an empty/unimplemented Worker.
resource "cloudflare_queue_consumer" "transcription" {
  count             = var.enable_transcription_consumer ? 1 : 0
  account_id        = var.cloudflare_account_id
  queue_id          = cloudflare_queue.transcription.queue_id
  type              = "worker"
  script_name       = cloudflare_worker.transcription.name
  dead_letter_queue = cloudflare_queue.transcription_dlq.queue_name

  settings = {
    batch_size       = 10
    max_retries      = 3
    max_wait_time_ms = 5000
  }
}

resource "random_password" "supabase_database" {
  length  = 32
  special = false
}

resource "supabase_project" "development" {
  organization_id   = var.supabase_organization_id
  name              = "VIVA Dev"
  database_password = random_password.supabase_database.result
  region            = var.supabase_region

  lifecycle {
    prevent_destroy = true
  }
}
