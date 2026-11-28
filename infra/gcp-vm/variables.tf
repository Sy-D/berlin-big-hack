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
variable "release_email" { type = string }
variable "billing_account" { type = string }
variable "monthly_budget_usd" { default = 250 }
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
