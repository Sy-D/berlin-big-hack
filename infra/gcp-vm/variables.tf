variable "iam_mode" {
  type    = string
  default = "full"
  validation {
    condition     = contains(["full", "lab"], var.iam_mode)
    error_message = "Choose full or lab."
  }
}
variable "region" { default = "europe-west3" }
variable "zone" { default = "europe-west3-a" }
variable "domain" { type = string }
variable "image" {
  type    = string
  default = null
  validation {
    condition     = var.iam_mode == "lab" || can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "Supply a digest-qualified Artifact Registry image."
  }
}
# Lab releases: the tuple cloudbuild/release.yaml prints. The VM downloads exactly this object
# generation, checks its SHA-256 before `docker load` and runs the recorded image ID.
variable "release" {
  type = object({
    object     = string
    generation = string
    sha256     = string
    image      = string
  })
  default = null
  validation {
    condition     = var.iam_mode != "lab" || var.release != null
    error_message = "Supply the release tuple in lab mode."
  }
  validation {
    condition = var.release == null || alltrue([
      can(regex("^releases/[0-9a-f]{40}/[0-9a-f-]{36}/image\\.tar$", var.release.object)),
      can(regex("^[1-9][0-9]{0,19}$", var.release.generation)),
      can(regex("^[0-9a-f]{64}$", var.release.sha256)),
      can(regex("^sha256:[0-9a-f]{64}$", var.release.image)),
    ])
    error_message = "Copy the release tuple exactly as cloudbuild/release.yaml printed it."
  }
}
# The release to keep loaded for rollback. Promotion moves the old release here.
variable "previous_release" {
  type = object({
    object     = string
    generation = string
    sha256     = string
    image      = string
  })
  default = null
  validation {
    condition = var.previous_release == null || alltrue([
      can(regex("^releases/[0-9a-f]{40}/[0-9a-f-]{36}/image\\.tar$", var.previous_release.object)),
      can(regex("^[1-9][0-9]{0,19}$", var.previous_release.generation)),
      can(regex("^[0-9a-f]{64}$", var.previous_release.sha256)),
      can(regex("^sha256:[0-9a-f]{64}$", var.previous_release.image)),
    ])
    error_message = "Copy the previous release tuple exactly as cloudbuild/release.yaml printed it."
  }
}
variable "release_email" {
  type    = string
  default = null
  validation {
    condition     = var.iam_mode == "lab" || try(length(trimspace(var.release_email)) > 0, false)
    error_message = "Supply release_email in full mode."
  }
}
variable "billing_account" {
  type    = string
  default = null
  validation {
    condition     = var.iam_mode == "lab" || try(length(trimspace(var.billing_account)) > 0, false)
    error_message = "Supply billing_account in full mode."
  }
}
variable "monthly_budget" { default = 250 }
variable "notification_channels" {
  type = list(string)
  validation {
    condition     = length(var.notification_channels) > 0
    error_message = "Supply a verified Monitoring notification channel."
  }
}
variable "secrets" { default = ["vonage", "gradium", "tavily", "clickhouse"] }
variable "enforce_org_policies" { default = false }
variable "sql_deletion_protection" { default = true }
