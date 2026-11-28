output "edge_ipv4" {
  description = "Public IPv4 address for the domain's A record."
  value       = google_compute_global_address.edge.address
}

output "app_url" {
  value = "https://${var.domain}"
}

output "database_connection_name" {
  value = google_sql_database_instance.postgres.connection_name
}

output "database_iam_users" {
  value = { for purpose, user in google_sql_user.database : purpose => user.name }
}

output "migration_service_account" {
  value = google_service_account.migrator.email
}

output "migration_network" {
  description = "Direct VPC settings for a private migration runner."
  value = {
    network    = google_compute_network.app.name
    subnetwork = google_compute_subnetwork.run.name
    tag        = local.db_client_tag
  }
}
