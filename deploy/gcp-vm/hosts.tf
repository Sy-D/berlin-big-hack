resource "google_compute_instance" "host" {
  for_each                  = { app = { type = "e2-small", ip = local.app_ip, size = 20 }, manager = { type = "e2-custom-4-8192", ip = local.manager_ip, size = 60 } }
  tags                      = local.lab ? ["gce-${each.key}"] : null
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
    email  = local.lab ? local.app_email : google_service_account.identity[each.key].email
    scopes = local.lab && each.key == "manager" ? ["logging-write", "monitoring-write"] : ["cloud-platform"]
  }
  metadata = merge({
    enable-oslogin         = "TRUE"
    enable-oslogin-2fa     = "TRUE"
    block-project-ssh-keys = "TRUE"
    serial-port-enable     = "FALSE"
    startup-script = join("\n", [file("${path.module}/host/common.sh"), templatefile("${path.module}/host/${each.key}.sh.tftpl", {
      app_ip     = local.app_ip
      manager_ip = local.manager_ip
      lab        = local.lab
      lab_sql_setup = local.lab && each.key == "app" ? templatefile("${path.module}/host/lab-sql.sh.tftpl", {
        project    = var.project_id
        connection = google_sql_database_instance.app.connection_name
        secrets    = var.secrets
      }) : ""
      caddy      = file("${path.module}/host/Caddyfile")
      origin     = "https://${var.domain}"
      connection = google_sql_database_instance.app.connection_name
    })])
  }, each.key == "app" ? { app-image = var.image } : {})
  depends_on = [google_compute_router_nat.nat, google_compute_firewall.ingress, google_project_iam_member.runtime, google_artifact_registry_repository_iam_member.reader, google_secret_manager_secret_iam_member.reader, google_project_iam_member.inference, google_secret_manager_secret_version.sql, google_secret_manager_secret_iam_member.sql_app]
}
