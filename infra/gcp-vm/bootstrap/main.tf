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
  for_each           = setsubtract(toset(concat(["cloudresourcemanager", "compute", "servicenetworking", "sqladmin", "artifactregistry", "containerscanning", "containeranalysis", "secretmanager", "logging", "monitoring", "iam", "iamcredentials", "sts", "iap", "aiplatform", "billingbudgets", "oslogin", "securitycenter"], local.lab ? ["cloudbuild", "storage"] : [])), local.lab ? toset(["billingbudgets", "securitycenter", "sts", "iamcredentials"]) : toset([]))
  service            = "${each.key}.googleapis.com"
  disable_on_destroy = false
}

# Lab mode builds with Cloud Build (operator-submitted, see cloudbuild/submit.sh). Each bucket
# and build identity gets resource-level grants only; neither build account can read state.
locals {
  lab = var.iam_mode == "lab"
  build_buckets = local.lab ? {
    source   = { name = "${var.project_id}-cb-source", days = 7, versioned = false }
    logs     = { name = "${var.project_id}-cb-logs", days = 90, versioned = true }
    releases = { name = "${var.project_id}-gce-releases", days = null, versioned = true }
  } : {}
  build_grants = local.lab ? {
    ci-source        = { bucket = "source", role = "roles/storage.objectViewer", account = "ci" }
    release-source   = { bucket = "source", role = "roles/storage.objectViewer", account = "release" }
    ci-logs          = { bucket = "logs", role = "roles/storage.objectUser", account = "ci" }
    release-logs     = { bucket = "logs", role = "roles/storage.objectUser", account = "release" }
    ci-logs-bucket   = { bucket = "logs", role = "roles/storage.legacyBucketReader", account = "ci" }
    release-logs-bkt = { bucket = "logs", role = "roles/storage.legacyBucketReader", account = "release" }
    release-publish  = { bucket = "releases", role = "roles/storage.objectCreator", account = "release" }
  } : {}
}
resource "google_service_account" "build" {
  for_each     = local.lab ? toset(["ci", "release"]) : toset([])
  account_id   = "cb-${each.key}"
  display_name = "Cloud Build ${each.key}"
}
resource "google_storage_bucket" "build" {
  for_each                    = local.build_buckets
  name                        = each.value.name
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  versioning { enabled = each.value.versioned }
  logging { log_bucket = google_storage_bucket.state_access_logs.name }
  dynamic "lifecycle_rule" {
    for_each = each.value.days == null ? [] : [each.value.days]
    content {
      condition { age = lifecycle_rule.value }
      action { type = "Delete" }
    }
  }
  # Replaced or deleted generations stay recoverable for 30 days, then expire.
  dynamic "lifecycle_rule" {
    for_each = each.value.versioned ? [30] : []
    content {
      condition {
        with_state                 = "ARCHIVED"
        days_since_noncurrent_time = lifecycle_rule.value
      }
      action { type = "Delete" }
    }
  }
  lifecycle_rule {
    condition { age = 1 }
    action { type = "AbortIncompleteMultipartUpload" }
  }
}
resource "google_storage_bucket_iam_member" "build" {
  for_each = local.build_grants
  bucket   = google_storage_bucket.build[each.value.bucket].name
  role     = each.value.role
  member   = google_service_account.build[each.value.account].member
}
output "build_service_accounts" {
  value = { for key, account in google_service_account.build : key => account.email }
}
output "build_buckets" {
  value = { for key, bucket in google_storage_bucket.build : key => bucket.name }
}
