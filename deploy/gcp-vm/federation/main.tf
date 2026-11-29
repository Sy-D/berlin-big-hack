variable "repository_id" { type = string }
variable "repository_owner_id" { type = string }
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "gce-release"
  display_name              = "GitHub main releases"
}
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  attribute_mapping = {
    "google.subject"          = "assertion.sub"
    "attribute.repository_id" = "assertion.repository_id"
  }
  attribute_condition = "assertion.repository_owner_id == '${var.repository_owner_id}' && assertion.repository_id == '${var.repository_id}' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'push' && assertion.workflow_ref.startsWith(assertion.repository + '/.github/workflows/release.yml@')"
  oidc { issuer_uri = "https://token.actions.githubusercontent.com" }
}
resource "google_service_account" "release" {
  account_id   = "gce-release"
  display_name = "Release image publisher"
}
resource "google_service_account_iam_member" "workflow" {
  service_account_id = google_service_account.release.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository_id/${var.repository_id}"
}
output "provider_name" { value = google_iam_workload_identity_pool_provider.github.name }
output "release_email" { value = google_service_account.release.email }
