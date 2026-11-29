variable "iam_mode" {
  type    = string
  default = "full"
  validation {
    condition     = contains(["full", "lab"], var.iam_mode)
    error_message = "Choose full or lab."
  }
}
variable "bucket" { type = string }
variable "region" { default = "europe-west3" }
resource "google_storage_bucket" "state" {
  name                        = var.bucket
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning { enabled = true }
  logging { log_bucket = google_storage_bucket.state_access_logs.name }
  lifecycle { prevent_destroy = true }
}
resource "google_storage_bucket" "state_access_logs" {
  name                        = "${var.bucket}-access-logs"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning { enabled = true }
  lifecycle_rule {
    condition { age = 90 }
    action { type = "Delete" }
  }
  logging { log_bucket = "${var.bucket}-access-logs" }
}
resource "google_storage_bucket_iam_member" "access_logs_writer" {
  bucket = google_storage_bucket.state_access_logs.name
  role   = "roles/storage.objectCreator"
  member = "group:cloud-storage-analytics@google.com"
}
resource "google_project_service" "api" {
  for_each           = setsubtract(toset(["cloudresourcemanager", "compute", "servicenetworking", "sqladmin", "artifactregistry", "containerscanning", "containeranalysis", "secretmanager", "logging", "monitoring", "iam", "iamcredentials", "sts", "iap", "aiplatform", "billingbudgets", "oslogin", "securitycenter"]), var.iam_mode == "lab" ? toset(["billingbudgets", "securitycenter", "sts", "iamcredentials"]) : toset([]))
  service            = "${each.key}.googleapis.com"
  disable_on_destroy = false
}
