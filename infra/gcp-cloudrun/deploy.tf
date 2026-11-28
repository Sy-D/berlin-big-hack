data "google_service_account" "deploy" {
  account_id = "${var.name}-deploy"
}

resource "google_project_iam_custom_role" "release" {
  role_id     = "${replace(var.name, "-", "_")}_run_release"
  title       = "${var.name} Cloud Run release"
  permissions = ["run.services.get", "run.services.update"]

  depends_on = [google_project_service.enabled["run.googleapis.com"]]
}

resource "google_cloud_run_v2_service_iam_member" "release" {
  location = google_cloud_run_v2_service.app.location
  name     = google_cloud_run_v2_service.app.name
  role     = google_project_iam_custom_role.release.name
  member   = data.google_service_account.deploy.member
}

resource "google_project_iam_custom_role" "release_status" {
  role_id     = "${replace(var.name, "-", "_")}_run_release_status"
  title       = "${var.name} Cloud Run release operation status"
  permissions = ["run.operations.get"]

  depends_on = [google_project_service.enabled["run.googleapis.com"]]
}

resource "google_project_iam_member" "release_status" {
  project = var.project_id
  role    = google_project_iam_custom_role.release_status.name
  member  = data.google_service_account.deploy.member
}

resource "google_service_account_iam_member" "release_runtime" {
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = data.google_service_account.deploy.member
}
