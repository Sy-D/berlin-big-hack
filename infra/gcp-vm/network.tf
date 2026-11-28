resource "google_compute_network" "private" {
  name                    = "gce-private"
  auto_create_subnetworks = false
}
resource "google_compute_subnetwork" "hosts" {
  name                     = "gce-hosts"
  region                   = var.region
  network                  = google_compute_network.private.id
  ip_cidr_range            = "10.72.0.0/24"
  private_ip_google_access = true
  log_config {
    aggregation_interval = "INTERVAL_5_SEC"
    flow_sampling        = 0.5
    metadata             = "EXCLUDE_ALL_METADATA"
  }
}
resource "google_compute_router" "router" {
  name    = "gce-router"
  network = google_compute_network.private.id
  region  = var.region
}
resource "google_compute_router_nat" "nat" {
  name                               = "gce-nat"
  region                             = var.region
  router                             = google_compute_router.router.name
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"
  subnetwork {
    name                    = google_compute_subnetwork.hosts.id
    source_ip_ranges_to_nat = ["PRIMARY_IP_RANGE"]
  }
}
locals {
  app_ip     = cidrhost(google_compute_subnetwork.hosts.ip_cidr_range, 10)
  manager_ip = cidrhost(google_compute_subnetwork.hosts.ip_cidr_range, 11)
  proxies    = ["130.211.0.0/22", "35.191.0.0/16"]
  ingress = merge({
    proxy     = { sources = local.proxies, ports = ["8080"], targets = ["app"] }
    ssh       = { sources = ["35.235.240.0/20"], ports = ["22"], targets = ["app", "manager"] }
    dashboard = { sources = ["35.235.240.0/20"], ports = ["443"], targets = ["manager"] }
    wazuh     = { sources = ["${local.app_ip}/32"], ports = ["1514", "1515"], targets = ["manager"] }
    }, local.lab ? {
    # Lab log forwarding from the zero-role app VM to the manager (host/lab-app.sh.tftpl).
    syslog = { sources = ["${local.app_ip}/32"], ports = ["6514-6516"], targets = ["manager"] }
  } : {})
}
resource "google_compute_firewall" "ingress" {
  for_each                = local.ingress
  name                    = "gce-${each.key}"
  network                 = google_compute_network.private.id
  source_ranges           = each.value.sources
  target_tags             = local.lab ? [for target in each.value.targets : "gce-${target}"] : null
  target_service_accounts = local.lab ? null : [for target in each.value.targets : google_service_account.identity[target].email]
  allow {
    protocol = "tcp"
    ports    = each.value.ports
  }
  log_config { metadata = "EXCLUDE_ALL_METADATA" }
}
resource "google_compute_global_address" "services" {
  name          = "gce-services"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 20
  network       = google_compute_network.private.id
}
resource "google_service_networking_connection" "sql" {
  network                 = google_compute_network.private.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.services.name]
}
