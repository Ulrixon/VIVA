locals {
  api_worker_name           = "${var.project_prefix}-api"
  transcription_worker_name = "${var.project_prefix}-transcription"

  # Pages production, its PR previews, and the Vite dev server (uploads and viewing).
  upload_cors_origins = [
    "https://${var.project_prefix}.pages.dev",
    "https://*.${var.project_prefix}.pages.dev",
    "http://localhost:5173",
  ]
}

# R2 buckets are private by default. Standard is intentional: it is the only
# storage class with an included free tier and has no minimum storage duration.
# Task 9.1: browsers upload with presigned PUT URLs, allowed by the CORS below.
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

# One CORS configuration per bucket, so both rules live here.
# browser-upload: presigned PUT uploads. Content-Length is set by the browser
# and is not a request header the page can choose.
# browser-view: presigned GET viewing links. The Video.js player loads media
# with crossorigin="anonymous" (SubmissionVideoPlayer.tsx), so R2 must answer
# its GET and HEAD with CORS headers, and expose the range headers it seeks with.
resource "cloudflare_r2_bucket_cors" "upload" {
  for_each = {
    recordings = cloudflare_r2_bucket.recordings.name
    reports    = cloudflare_r2_bucket.reports.name
  }

  account_id  = var.cloudflare_account_id
  bucket_name = each.value
  rules = [{
    id = "browser-upload"
    allowed = {
      methods = ["PUT"]
      origins = local.upload_cors_origins
      headers = each.key == "recordings" ? ["Content-Type", "If-None-Match"] : ["Content-Type"]
    }
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
    }, {
    id = "browser-view"
    allowed = {
      methods = ["GET", "HEAD"]
      origins = local.upload_cors_origins
      headers = ["Range"]
    }
    expose_headers  = ["Accept-Ranges", "Content-Length", "Content-Range", "Content-Type", "ETag"]
    max_age_seconds = 3600
  }]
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

  # The reviewed backend's Wrangler config owns its endpoint, preview URLs,
  # and logs. Provider defaults otherwise disable them on the next apply.
  lifecycle {
    ignore_changes = [observability, subdomain]
  }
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
# When enabled later, cap consumer concurrency at one until throughput and
# upstream transcription spend are measured. This does not cap queue writes.
resource "cloudflare_queue_consumer" "transcription" {
  count             = var.enable_transcription_consumer ? 1 : 0
  account_id        = var.cloudflare_account_id
  queue_id          = cloudflare_queue.transcription.queue_id
  type              = "worker"
  script_name       = cloudflare_worker.transcription.name
  dead_letter_queue = cloudflare_queue.transcription_dlq.queue_name

  settings = {
    batch_size       = 10
    max_concurrency  = 1
    max_retries      = 3
    max_wait_time_ms = 5000
  }
}

# The project already exists. Import keeps Terraform from creating a duplicate.
# Supabase does not return its current database password via the API. This
# placeholder is not the real password and is ignored for future changes.
import {
  to = supabase_project.viva
  id = var.supabase_project_ref
}

resource "supabase_project" "viva" {
  organization_id   = var.supabase_organization_id
  name              = "VIVA"
  database_password = "unused-import-placeholder"
  region            = "us-east-2"

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [database_password, instance_size]
  }
}
