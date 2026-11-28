# Lab mode creates only the app identity and grants it no project roles: just the release
# bucket and named secrets below. The manager keeps the Compute default account in lab, limited
# by its OAuth scopes to log and metric writes (see hosts.tf).
resource "google_service_account" "identity" {
  for_each   = local.lab ? toset(["app"]) : toset(["app", "migrator", "manager"])
  account_id = "gce-${each.key}"
}
locals {
  lab            = var.iam_mode == "lab"
  app_email      = google_service_account.identity["app"].email
  default_email  = "${data.google_project.current.number}-compute@developer.gserviceaccount.com"
  release_bucket = "${var.project_id}-gce-releases" # created by bootstrap/ in lab mode
  identity_roles = {
    app      = ["logging.logWriter", "monitoring.metricWriter", "cloudsql.client", "cloudsql.instanceUser"]
    manager  = ["logging.logWriter", "monitoring.metricWriter"]
    migrator = ["cloudsql.client", "cloudsql.instanceUser"]
  }
  bindings = merge([for identity, roles in local.identity_roles : { for role in roles : "${identity}-${role}" => { identity = identity, role = role } }]...)
}
resource "google_project_iam_member" "runtime" {
  for_each = local.lab ? {} : local.bindings
  project  = var.project_id
  role     = "roles/${each.value.role}"
  member   = "serviceAccount:${google_service_account.identity[each.value.identity].email}"
}
resource "google_project_iam_custom_role" "inference" {
  count       = local.lab ? 0 : 1
  role_id     = "gceModelInference"
  title       = "Vertex model inference"
  permissions = ["aiplatform.endpoints.predict"]
}
resource "google_project_iam_member" "inference" {
  count   = local.lab ? 0 : 1
  project = var.project_id
  role    = google_project_iam_custom_role.inference[0].name
  member  = "serviceAccount:${local.app_email}"
}
resource "google_artifact_registry_repository" "app" {
  location      = var.region
  repository_id = "gce-app"
  format        = "DOCKER"
  vulnerability_scanning_config { enablement_config = "INHERITED" }
}
resource "google_artifact_registry_repository_iam_member" "reader" {
  count      = local.lab ? 0 : 1
  location   = var.region
  repository = google_artifact_registry_repository.app.name
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${local.app_email}"
}
resource "google_artifact_registry_repository_iam_member" "publisher" {
  count      = local.lab ? 0 : 1
  location   = var.region
  repository = google_artifact_registry_repository.app.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${var.release_email}"
}
resource "google_secret_manager_secret" "app" {
  for_each  = toset(var.secrets)
  secret_id = each.key
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
}
resource "google_secret_manager_secret_iam_member" "reader" {
  for_each  = google_secret_manager_secret.app
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.app_email}"
}
resource "google_sql_database_instance" "app" {
  name                = "gce-postgres"
  database_version    = "POSTGRES_16"
  region              = var.region
  deletion_protection = var.sql_deletion_protection
  depends_on          = [google_service_networking_connection.sql]
  settings {
    edition                     = "ENTERPRISE"
    tier                        = "db-custom-1-3840"
    disk_type                   = "PD_SSD"
    disk_autoresize             = true
    deletion_protection_enabled = var.sql_deletion_protection
    ip_configuration {
      ipv4_enabled    = false
      private_network = google_compute_network.private.id
      ssl_mode        = "TRUSTED_CLIENT_CERTIFICATE_REQUIRED"
    }
    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }
    dynamic "database_flags" {
      for_each = { "cloudsql.iam_authentication" = local.lab ? "off" : "on", log_temp_files = "0", log_lock_waits = "on", log_connections = "on", log_disconnections = "on", log_checkpoints = "on", log_min_messages = "warning", log_min_error_statement = "error" }
      content {
        name  = database_flags.key
        value = database_flags.value
      }
    }
  }
}
resource "google_sql_database" "app" {
  deletion_policy = "ABANDON"
  name            = "app"
  instance        = google_sql_database_instance.app.name
}
resource "google_sql_user" "iam" {
  deletion_policy = "ABANDON"
  for_each        = local.lab ? toset([]) : toset(["app", "migrator"])
  instance        = google_sql_database_instance.app.name
  name            = trimsuffix(google_service_account.identity[each.key].email, ".gserviceaccount.com")
  type            = "CLOUD_IAM_SERVICE_ACCOUNT"
}
resource "google_storage_bucket_iam_member" "release_reader" {
  count  = local.lab ? 1 : 0
  bucket = local.release_bucket
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${local.app_email}"
}
