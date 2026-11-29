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
  type = string
  validation {
    condition     = can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "Supply a digest-qualified Artifact Registry image."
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
# Each runtime secret holds a JSON object of container environment variables (lab mode).
variable "secrets" { default = ["app-env", "vonage", "gradium", "tavily", "clickhouse"] }
variable "enforce_org_policies" { default = false }
variable "sql_deletion_protection" { default = true }
