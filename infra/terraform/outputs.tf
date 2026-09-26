output "pages_project_name" {
  value = cloudflare_pages_project.frontend.name
}

output "pages_url" {
  value = "https://${cloudflare_pages_project.frontend.subdomain}"
}

output "api_worker_name" {
  value = cloudflare_worker.api.name
}

output "transcription_worker_name" {
  value = cloudflare_worker.transcription.name
}

output "transcription_queue_name" {
  value = cloudflare_queue.transcription.queue_name
}

output "transcription_dlq_name" {
  value = cloudflare_queue.transcription_dlq.queue_name
}

output "recordings_bucket_name" {
  value = cloudflare_r2_bucket.recordings.name
}

output "reports_bucket_name" {
  value = cloudflare_r2_bucket.reports.name
}

output "supabase_project_ref" {
  value = supabase_project.development.id
}

output "supabase_database_password" {
  description = "Store securely outside Terraform state before rotating or migrating state."
  value       = random_password.supabase_database.result
  sensitive   = true
}
