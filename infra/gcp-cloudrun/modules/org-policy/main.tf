terraform {
  required_providers {
    google = {
      source = "hashicorp/google"
    }
  }
}

variable "project_number" {
  description = "Project number at which to enforce these organization policies."
  type        = string
}

resource "google_org_policy_policy" "enforced" {
  for_each = toset([
    "iam.managed.disableServiceAccountKeyCreation",
    "iam.managed.disableServiceAccountKeyUpload",
    "sql.restrictPublicIp",
  ])

  name   = "projects/${var.project_number}/policies/${each.key}"
  parent = "projects/${var.project_number}"

  spec {
    rules {
      enforce = "TRUE"
    }
  }
}

resource "google_org_policy_policy" "run_ingress" {
  name   = "projects/${var.project_number}/policies/run.allowedIngress"
  parent = "projects/${var.project_number}"

  spec {
    rules {
      values {
        allowed_values = ["internal", "internal-and-cloud-load-balancing"]
      }
    }
  }
}
