locals {
  password_users = local.lab ? toset(["app", "migrator"]) : toset([])
}

resource "random_password" "sql" {
  for_each = local.password_users
  length   = 40
}

resource "google_sql_user" "password" {
  for_each = local.password_users
  instance = google_sql_database_instance.app.name
  name     = "lab_${each.key}"
  type     = "BUILT_IN"
  password = random_password.sql[each.key].result
  # Explicit membership avoids the default cloudsqlsuperuser grant.
  database_roles  = ["pg_use_reserved_connections"]
  deletion_policy = "ABANDON"
}

resource "google_secret_manager_secret" "sql" {
  for_each  = local.password_users
  secret_id = "gce-sql-${each.key}"
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
}

resource "google_secret_manager_secret_version" "sql" {
  for_each    = google_sql_user.password
  secret      = google_secret_manager_secret.sql[each.key].id
  secret_data = random_password.sql[each.key].result
}

resource "google_secret_manager_secret_iam_member" "sql_app" {
  count     = local.lab ? 1 : 0
  secret_id = google_secret_manager_secret.sql["app"].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.app_email}"
}
