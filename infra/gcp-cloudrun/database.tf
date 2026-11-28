locals {
  db_client_tag = "${var.name}-sql-client"
  database_users = {
    runtime  = google_service_account.runtime.email
    migrator = google_service_account.migrator.email
  }
  database_roles = {
    connect = "roles/cloudsql.client"
    login   = "roles/cloudsql.instanceUser"
  }
  database_grants = {
    for pair in setproduct(keys(local.database_users), keys(local.database_roles)) :
    "${pair[0]}-${pair[1]}" => {
      email = local.database_users[pair[0]]
      role  = local.database_roles[pair[1]]
    }
  }
}

resource "google_sql_database_instance" "postgres" {
  name                = "${var.name}-postgres"
  database_version    = "POSTGRES_16"
  deletion_protection = var.enable_deletion_protection

  settings {
    edition                     = "ENTERPRISE"
    tier                        = var.sql_tier
    availability_type           = var.sql_availability_type
    disk_size                   = 10
    disk_autoresize             = true
    deletion_protection_enabled = var.enable_deletion_protection
    connector_enforcement       = "REQUIRED"

    ip_configuration {
      ipv4_enabled       = false
      private_network    = google_compute_network.app.id
      allocated_ip_range = google_compute_global_address.sql.name
      ssl_mode           = "ENCRYPTED_ONLY"
    }

    database_flags {
      name  = "cloudsql.iam_authentication"
      value = "on"
    }

    database_flags {
      name  = "log_connections"
      value = "on"
    }

    database_flags {
      name  = "log_disconnections"
      value = "on"
    }

    database_flags {
      name  = "log_checkpoints"
      value = "on"
    }

    backup_configuration {
      enabled                        = true
      start_time                     = "03:00"
      point_in_time_recovery_enabled = true
      transaction_log_retention_days = 7

      backup_retention_settings {
        retained_backups = 7
        retention_unit   = "COUNT"
      }
    }

    insights_config {
      query_insights_enabled  = var.sql_query_insights
      query_string_length     = 256
      query_plans_per_minute  = 0
      record_application_tags = false
      record_client_address   = false
    }
  }

  depends_on = [
    google_project_service.enabled["sqladmin.googleapis.com"],
    google_service_networking_connection.sql,
    module.org_policy,
  ]
}

resource "google_sql_database" "app" {
  name     = "app"
  instance = google_sql_database_instance.postgres.name
}

resource "google_project_iam_member" "database" {
  for_each = local.database_grants

  project = var.project_id
  role    = each.value.role
  member  = "serviceAccount:${each.value.email}"

  condition {
    title      = "${var.name}-postgres-only"
    expression = "resource.name == 'projects/${var.project_id}/instances/${google_sql_database_instance.postgres.name}' && resource.service == 'sqladmin.googleapis.com'"
  }
}

resource "google_sql_user" "database" {
  for_each = local.database_users

  name     = trimsuffix(each.value, ".gserviceaccount.com")
  instance = google_sql_database_instance.postgres.name
  type     = "CLOUD_IAM_SERVICE_ACCOUNT"

  depends_on = [google_project_iam_member.database]
}
