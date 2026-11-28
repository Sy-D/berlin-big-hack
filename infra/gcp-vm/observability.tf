data "google_project" "current" {}
locals {
  counters = {
    iam_change    = { filter = "protoPayload.methodName =~ \"(?i)setiampolicy\"", threshold = 0 }
    ssh_login     = { filter = "log_id(\"auth\") AND jsonPayload.message =~ \"sshd.*Accepted\"", threshold = 0 }
    sudo_use      = { filter = "log_id(\"auth\") AND jsonPayload.message =~ \"sudo.*COMMAND=\"", threshold = 0 }
    service_shell = { filter = "log_id(\"audit\") AND jsonPayload.message : \"service_shell\" AND jsonPayload.message : \"SYSCALL\"", threshold = 0 }
    mfa_failures  = { filter = "log_id(\"application\") AND jsonPayload.event=\"auth.mfa_failed\"", threshold = 4 }
    sms_cap       = { filter = "log_id(\"application\") AND jsonPayload.event=\"auth.sms_cap_reached\"", threshold = 0 }
  }
}
resource "google_logging_project_bucket_config" "security" {
  location       = "global"
  project        = var.project_id
  bucket_id      = "gce-security"
  retention_days = 30
}
resource "google_logging_project_sink" "security" {
  name                   = "gce-security"
  destination            = "logging.googleapis.com/${google_logging_project_bucket_config.security.id}"
  filter                 = "resource.type=(\"gce_instance\" OR \"http_load_balancer\" OR \"cloudsql_database\") OR protoPayload.methodName =~ \"(?i)setiampolicy\""
  unique_writer_identity = true
}
resource "google_project_iam_member" "sink" {
  project = var.project_id
  role    = "roles/logging.bucketWriter"
  member  = google_logging_project_sink.security.writer_identity
  condition {
    title      = "OnlySecurityBucket"
    expression = "resource.name.endsWith('/locations/global/buckets/gce-security')"
  }
}
resource "google_project_iam_audit_config" "secrets" {
  project = var.project_id
  service = "secretmanager.googleapis.com"
  audit_log_config { log_type = "DATA_READ" }
}
resource "google_logging_metric" "security" {
  for_each = local.counters
  name     = "gce_${each.key}"
  filter   = each.value.filter
}
resource "google_monitoring_alert_policy" "security" {
  for_each              = { for key, counter in local.counters : key => counter if key != "iam_change" }
  display_name          = "GCE ${replace(each.key, "_", " ")}"
  combiner              = "OR"
  notification_channels = var.notification_channels
  conditions {
    display_name = "Events in five minutes"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.security[each.key].name}\" AND resource.type=\"gce_instance\""
      comparison      = "COMPARISON_GT"
      threshold_value = each.value.threshold
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }
}
resource "google_monitoring_alert_policy" "iam_change" {
  display_name          = "IAM policy changed"
  combiner              = "OR"
  notification_channels = var.notification_channels
  conditions {
    display_name = "IAM policy write"
    condition_matched_log { filter = local.counters.iam_change.filter }
  }
  alert_strategy {
    notification_rate_limit { period = "300s" }
  }
}
resource "google_billing_budget" "project" {
  billing_account = var.billing_account
  display_name    = "GCE demo monthly budget"
  budget_filter {
    projects        = ["projects/${data.google_project.current.number}"]
    calendar_period = "MONTH"
  }
  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.monthly_budget_usd)
    }
  }
  dynamic "threshold_rules" {
    for_each = [0.5, 0.9, 1]
    content { threshold_percent = threshold_rules.value }
  }
  all_updates_rule {
    monitoring_notification_channels = var.notification_channels
  }
}
