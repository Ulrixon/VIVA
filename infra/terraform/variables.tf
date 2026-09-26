variable "cloudflare_account_id" {
  description = "32-character Cloudflare Account ID (not an email address)."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-fA-F]{32}$", var.cloudflare_account_id))
    error_message = "cloudflare_account_id must be a 32-character hexadecimal Account ID."
  }
}

variable "supabase_organization_id" {
  description = "Supabase organization slug from Organization Settings, not its display name."
  type        = string

  validation {
    condition     = length(trimspace(var.supabase_organization_id)) > 0
    error_message = "supabase_organization_id must be a nonempty organization slug."
  }
}

variable "supabase_project_ref" {
  description = "Reference of the existing Supabase VIVA project to import, not a new project name."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{20}$", var.supabase_project_ref))
    error_message = "supabase_project_ref must be the 20-character project reference."
  }
}

variable "project_prefix" {
  description = "Prefix for development resource names. Changing it may replace resources."
  type        = string
  default     = "viva-dev"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,35}$", var.project_prefix))
    error_message = "project_prefix must be 3-36 lowercase letters, digits, or hyphens, starting with a letter."
  }
}

variable "enable_transcription_consumer" {
  description = "Set true only after the transcription Worker has deployed working queue-handler code."
  type        = bool
  default     = false
}
