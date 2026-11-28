terraform {
  required_version = "~> 1.12.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }
  }

  encryption {
    key_provider "pbkdf2" "state" {
      passphrase = var.state_passphrase
    }

    method "aes_gcm" "state" {
      keys = key_provider.pbkdf2.state
    }

    state {
      method   = method.aes_gcm.state
      enforced = true
    }

    plan {
      method   = method.aes_gcm.state
      enforced = true
    }
  }
}

variable "state_passphrase" {
  description = "High-entropy passphrase for OpenTofu state and plan encryption. Supply through TF_VAR_state_passphrase."
  type        = string
  sensitive   = true
  nullable    = false
}

provider "google" {
  project = var.project_id
  region  = var.region
}
