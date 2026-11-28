resource "google_compute_network" "app" {
  name                    = "${var.name}-vpc"
  auto_create_subnetworks = false

  depends_on = [google_project_service.enabled["compute.googleapis.com"]]
}

resource "google_compute_subnetwork" "run" {
  name                     = "${var.name}-run"
  ip_cidr_range            = var.run_subnet_cidr
  network                  = google_compute_network.app.id
  private_ip_google_access = true

  log_config {
    aggregation_interval = "INTERVAL_5_MIN"
    flow_sampling        = 0.1
    metadata             = "EXCLUDE_ALL_METADATA"
  }
}

resource "google_compute_global_address" "sql" {
  name          = "${var.name}-sql-private"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  address       = var.sql_private_service_address
  prefix_length = 24
  network       = google_compute_network.app.id
}

resource "google_service_networking_connection" "sql" {
  network                 = google_compute_network.app.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.sql.name]

  depends_on = [google_project_service.enabled["servicenetworking.googleapis.com"]]
}

resource "google_compute_firewall" "sql_connector" {
  name               = "${var.name}-allow-sql"
  network            = google_compute_network.app.name
  direction          = "EGRESS"
  priority           = 900
  destination_ranges = ["${google_sql_database_instance.postgres.private_ip_address}/32"]
  target_tags        = [local.db_client_tag]

  allow {
    protocol = "tcp"
    ports    = ["3307"]
  }
}

resource "google_compute_firewall" "deny_other_vpc_egress" {
  name               = "${var.name}-deny-vpc-egress"
  network            = google_compute_network.app.name
  direction          = "EGRESS"
  priority           = 1000
  destination_ranges = ["0.0.0.0/0"]
  target_tags        = [local.db_client_tag]

  deny {
    protocol = "all"
  }
}
