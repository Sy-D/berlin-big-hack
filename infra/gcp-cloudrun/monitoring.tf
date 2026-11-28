locals {
  filtered_events = {
    iam_policy_change = {
      label = "IAM policy change"
      filter = join(" AND ", [
        "log_id(\"cloudaudit.googleapis.com/activity\")",
        "protoPayload.methodName=~\"(?i)(^|[.])setiampolicy$\"",
      ])
    }
    armor_block = {
      label = "Cloud Armor block spike"
      filter = join(" AND ", [
        "resource.type=\"http_load_balancer\"",
        "jsonPayload.enforcedSecurityPolicy.name=\"${google_compute_security_policy.app.name}\"",
        "jsonPayload.enforcedSecurityPolicy.outcome=\"DENY\"",
      ])
    }
    mfa_failed = {
      label  = "MFA failure burst"
      filter = "${local.app_auth_logs} AND jsonPayload.event=\"auth.mfa_failed\""
    }
    sms_cap_reached = {
      label  = "SMS cap reached"
      filter = "${local.app_auth_logs} AND jsonPayload.event=\"auth.sms_cap_reached\""
    }
  }

  app_auth_logs = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.service_name=\"${var.name}\"",
    "resource.labels.location=\"${var.region}\"",
    "(log_id(\"run.googleapis.com/stdout\") OR log_id(\"run.googleapis.com/stderr\"))",
  ])

  security_log_filters = [
    local.filtered_events.iam_policy_change.filter,
    "resource.type=\"http_load_balancer\" AND jsonPayload.enforcedSecurityPolicy.name=\"${google_compute_security_policy.app.name}\"",
    "${local.app_auth_logs} AND jsonPayload.event=~\"^auth[.]\"",
    "log_id(\"cloudaudit.googleapis.com/data_access\") AND protoPayload.serviceName=\"secretmanager.googleapis.com\"",
  ]

  threshold_alerts = {
    armor_block = {
      resource_type = "http_load_balancer"
      count         = 20
    }
    mfa_failed = {
      resource_type = "cloud_run_revision"
      count         = 5
    }
  }
}

resource "google_project_iam_audit_config" "secret_access" {
  project = var.project_id
  service = "secretmanager.googleapis.com"

  audit_log_config {
    log_type = "DATA_READ"
  }
}

resource "google_logging_project_bucket_config" "security" {
  project          = var.project_id
  location         = var.region
  bucket_id        = "${var.name}-security"
  retention_days   = 30
  enable_analytics = true

  depends_on = [google_project_service.enabled["logging.googleapis.com"]]
}

resource "google_logging_project_sink" "security" {
  name        = "${var.name}-security"
  destination = "logging.googleapis.com/${google_logging_project_bucket_config.security.name}"
  filter      = join(" OR ", [for filter in local.security_log_filters : "(${filter})"])
}

resource "google_logging_metric" "security" {
  for_each = local.filtered_events

  name        = "${var.name}/${each.key}"
  description = each.value.label
  filter      = each.value.filter

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }

  depends_on = [google_project_service.enabled["logging.googleapis.com"]]
}

resource "google_monitoring_notification_channel" "operations" {
  display_name = "${var.name} operations"
  type         = "email"

  labels = {
    email_address = var.notification_email
  }

  depends_on = [google_project_service.enabled["monitoring.googleapis.com"]]
}

resource "google_monitoring_alert_policy" "burst" {
  for_each = local.threshold_alerts

  display_name          = "${var.name}: ${local.filtered_events[each.key].label}"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.operations.name]

  conditions {
    display_name = "${each.value.count} events in five minutes"

    condition_threshold {
      filter = join(" AND ", [
        "metric.type=\"logging.googleapis.com/user/${google_logging_metric.security[each.key].name}\"",
        "resource.type=\"${each.value.resource_type}\"",
      ])

      comparison      = "COMPARISON_GT"
      threshold_value = each.value.count - 1
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }
}

resource "google_monitoring_alert_policy" "event" {
  for_each = toset(["iam_policy_change", "sms_cap_reached"])

  display_name          = "${var.name}: ${local.filtered_events[each.key].label}"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.operations.name]

  conditions {
    display_name = local.filtered_events[each.key].label

    condition_matched_log {
      filter = google_logging_metric.security[each.key].filter
    }
  }

  alert_strategy {
    auto_close = "1800s"

    notification_rate_limit {
      period = "300s"
    }
  }
}

resource "google_billing_budget" "project" {
  billing_account = var.billing_account_id
  display_name    = "${var.name} monthly gross spend"

  budget_filter {
    projects               = ["projects/${data.google_project.current.number}"]
    credit_types_treatment = "EXCLUDE_ALL_CREDITS"
  }

  amount {
    specified_amount {
      units = tostring(var.budget_units)
    }
  }

  threshold_rules {
    threshold_percent = 0.5
  }

  threshold_rules {
    threshold_percent = 0.9
  }

  threshold_rules {
    threshold_percent = 1
  }

  all_updates_rule {
    monitoring_notification_channels = [google_monitoring_notification_channel.operations.name]
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.enabled["billingbudgets.googleapis.com"]]
}
