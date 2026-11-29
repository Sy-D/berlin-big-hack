variable "project_id" { type = string }
terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "= 8.12.0"
    }
  }
}
resource "google_project_organization_policy" "flag" {
  for_each   = toset(["compute.requireOsLogin", "compute.requireShieldedVm", "iam.disableServiceAccountKeyCreation", "sql.restrictPublicIp"])
  project    = var.project_id
  constraint = each.key
  boolean_policy { enforced = true }
}
resource "google_project_organization_policy" "external_ip" {
  project    = var.project_id
  constraint = "compute.vmExternalIpAccess"
  list_policy {
    deny { all = true }
  }
}
