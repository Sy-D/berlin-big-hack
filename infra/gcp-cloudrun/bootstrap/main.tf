variable "project_id" {
  description = "Google Cloud project ID for the state bucket."
  type        = string
}

variable "region" {
  description = "Location of the state bucket."
  type        = string
  default     = "europe-west3"
}

variable "state_bucket_name" {
  description = "Globally unique name for the OpenTofu state bucket."
  type        = string
}

resource "google_storage_bucket" "state" {
  name     = var.state_bucket_name
  location = var.region

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  versioning {
    enabled = true
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }

    condition {
      with_state                 = "ARCHIVED"
      days_since_noncurrent_time = 90
      num_newer_versions         = 5
    }
  }
}

output "state_bucket_name" {
  value = google_storage_bucket.state.name
}
