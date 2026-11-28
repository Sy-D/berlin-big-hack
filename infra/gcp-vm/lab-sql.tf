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

# The instance requires trusted client certificates (ssl_mode in data.tf). Lab hosts connect
# straight to the private IP with these instead of the Auth Proxy, so the app identity needs no
# Cloud SQL role: "Cloud SQL Client ... Not required for accessing an instance using IP addresses."
# Creating a certificate needs cloudsql.sslCerts.create on the operator.
resource "google_sql_ssl_cert" "client" {
  for_each    = local.password_users
  common_name = "lab-${each.key}"
  instance    = google_sql_database_instance.app.name
}

# Generated session-signing key for the app (AUTH_SECRET).
resource "random_password" "auth" {
  count   = local.lab ? 1 : 0
  length  = 64
  special = false
}

locals {
  # Secret ID => source. The server CA is the instance's own CA, so verify-ca pins this instance.
  lab_material = local.lab ? merge(
    { for user in local.password_users : "gce-sql-${user}-cert" => { user = user, field = "cert" } },
    { for user in local.password_users : "gce-sql-${user}-key" => { user = user, field = "private_key" } },
    { "gce-sql-server-ca" = { user = "app", field = "server_ca_cert" } },
  ) : {}
  # Only the app's own material is readable by the app VM; migrator material stays with operators.
  app_lab_secrets = local.lab ? toset(["gce-sql-app-cert", "gce-sql-app-key", "gce-sql-server-ca", "gce-app-auth"]) : toset([])
}

resource "google_secret_manager_secret" "lab" {
  for_each  = local.lab ? toset(concat(keys(local.lab_material), ["gce-app-auth"])) : toset([])
  secret_id = each.key
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
}

resource "google_secret_manager_secret_version" "lab" {
  for_each    = local.lab_material
  secret      = google_secret_manager_secret.lab[each.key].id
  secret_data = google_sql_ssl_cert.client[each.value.user][each.value.field]
}

resource "google_secret_manager_secret_version" "auth" {
  count       = local.lab ? 1 : 0
  secret      = google_secret_manager_secret.lab["gce-app-auth"].id
  secret_data = random_password.auth[0].result
}

resource "google_secret_manager_secret_iam_member" "lab_app" {
  for_each  = local.app_lab_secrets
  secret_id = google_secret_manager_secret.lab[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.app_email}"
}
