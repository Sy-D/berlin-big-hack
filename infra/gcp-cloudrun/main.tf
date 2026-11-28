locals {
  services = toset([
    "aiplatform.googleapis.com",
    "billingbudgets.googleapis.com",
    "compute.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "servicenetworking.googleapis.com",
    "sqladmin.googleapis.com",
  ])
}

data "google_project" "current" {}

resource "google_project_service" "enabled" {
  for_each = local.services

  service            = each.value
  disable_on_destroy = false
}

resource "google_project_service" "org_policy" {
  count = var.enable_org_policies ? 1 : 0

  service            = "orgpolicy.googleapis.com"
  disable_on_destroy = false
}

module "org_policy" {
  count  = var.enable_org_policies ? 1 : 0
  source = "./modules/org-policy"

  project_number = data.google_project.current.number

  depends_on = [google_project_service.org_policy]
}
