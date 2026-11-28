resource "google_compute_instance" "host" {
  for_each                  = { app = { type = "e2-small", ip = local.app_ip, size = 20 }, manager = { type = "e2-custom-4-8192", ip = local.manager_ip, size = 60 } }
  name                      = "gce-${each.key}"
  machine_type              = each.value.type
  zone                      = var.zone
  allow_stopping_for_update = true
  boot_disk {
    initialize_params {
      image = "ubuntu-os-cloud/ubuntu-2404-lts-amd64"
      type  = "pd-balanced"
      size  = each.value.size
    }
  }
  network_interface {
    subnetwork = google_compute_subnetwork.hosts.id
    network_ip = each.value.ip
  }
  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }
  service_account {
    email  = google_service_account.identity[each.key].email
    scopes = ["cloud-platform"]
  }
  metadata = merge({
    enable-oslogin         = "TRUE"
    enable-oslogin-2fa     = "TRUE"
    block-project-ssh-keys = "TRUE"
    serial-port-enable     = "FALSE"
    startup-script = join("\n", [file("${path.module}/host/common.sh"), templatefile("${path.module}/host/${each.key}.sh.tftpl", {
      app_ip     = local.app_ip
      manager_ip = local.manager_ip
      caddy      = file("${path.module}/host/Caddyfile")
      connection = google_sql_database_instance.app.connection_name
    })])
  }, each.key == "app" ? { app-image = var.image } : {})
  depends_on = [google_compute_router_nat.nat, google_compute_firewall.ingress, google_project_iam_member.runtime, google_artifact_registry_repository_iam_member.reader, google_secret_manager_secret_iam_member.reader, google_project_iam_member.inference]
}
