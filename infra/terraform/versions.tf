terraform {
  required_version = ">= 1.8.0, < 2.0.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.24.0"
    }

    supabase = {
      source  = "supabase/supabase"
      version = "~> 1.0"
    }

    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
}

# Credentials are supplied by CLOUDFLARE_API_TOKEN and SUPABASE_ACCESS_TOKEN.
provider "cloudflare" {}
provider "supabase" {}
