resource "google_service_account" "runtime" {
  account_id   = "${var.name}-runtime"
  display_name = "Cloud Run application runtime"
}

resource "google_service_account" "migrator" {
  account_id   = "${var.name}-migrator"
  display_name = "Postgres schema migrator"
}

resource "google_project_iam_custom_role" "vertex" {
  role_id     = "${replace(var.name, "-", "_")}_vertex_predict"
  title       = "${var.name} Gemini inference"
  permissions = ["aiplatform.endpoints.predict"]

  depends_on = [google_project_service.enabled["aiplatform.googleapis.com"]]
}

resource "google_project_iam_member" "vertex" {
  project = var.project_id
  role    = google_project_iam_custom_role.vertex.name
  member  = google_service_account.runtime.member
}

resource "google_secret_manager_secret" "app" {
  for_each = var.secret_versions

  secret_id = "${var.name}-${lower(replace(each.key, "_", "-"))}"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.enabled["secretmanager.googleapis.com"]]
}

resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each = google_secret_manager_secret.app

  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.runtime.member
}

resource "google_cloud_run_v2_service" "app" {
  name                 = var.name
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  default_uri_disabled = true
  invoker_iam_disabled = true
  deletion_protection  = var.enable_deletion_protection

  scaling {
    min_instance_count = 0
    max_instance_count = var.max_instances
  }

  template {
    service_account                  = google_service_account.runtime.email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"
    timeout                          = "300s"
    max_instance_request_concurrency = 20

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }

    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"

      network_interfaces {
        network    = google_compute_network.app.name
        subnetwork = google_compute_subnetwork.run.name
        tags       = [local.db_client_tag]
      }
    }

    containers {
      image = var.image

      ports {
        container_port = 8080
      }

      startup_probe {
        timeout_seconds   = 5
        period_seconds    = 10
        failure_threshold = 12

        http_get {
          path = "/healthz"
          port = 8080
        }
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true
      }

      dynamic "env" {
        for_each = {
          APP_ORIGIN      = "https://${var.domain}"
          DB_INSTANCE     = google_sql_database_instance.postgres.connection_name
          DB_NAME         = google_sql_database.app.name
          DB_USER         = google_sql_user.database["runtime"].name
          VERTEX_LOCATION = var.region
          VERTEX_PROJECT  = var.project_id
        }

        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.secret_versions

        content {
          name = env.key

          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.app[env.key].secret_id
              version = env.value
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_project_service.enabled["run.googleapis.com"],
    google_compute_firewall.sql_connector,
    google_compute_firewall.deny_other_vpc_egress,
    google_project_iam_member.vertex,
    google_secret_manager_secret_iam_member.runtime,
    module.org_policy,
  ]
}
