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
  # Lab: the app runs as gce-app, which holds no project roles. The manager keeps the Compute
  # default account (Editor in the lab project), so its scopes cap its tokens to log and metric
  # writes; it ships the app VM's forwarded logs. A zero-role manager could not write logs at all.
  service_account {
    email  = local.lab && each.key == "manager" ? local.default_email : google_service_account.identity[each.key].email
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
      lab_setup = local.lab && each.key == "app" ? templatefile("${path.module}/host/lab-app.sh.tftpl", {
        manager_ip = local.manager_ip
        tool       = file("${path.module}/host/gce_app.py")
        config = jsonencode({
          project     = var.project_id
          bucket      = local.release_bucket
          sql_host    = google_sql_database_instance.app.private_ip_address
          origin      = "https://${var.domain}"
          edge_header = local.edge_header
          env_secrets = var.secrets
        })
      }) : ""
      caddy      = templatefile("${path.module}/host/Caddyfile", { lab = local.lab })
      connection = google_sql_database_instance.app.connection_name
    })])
    }, each.key != "app" ? {} : local.lab ? {
    # Promotion and rollback are reviewed changes to these two values (README "Lab releases").
    app-release          = jsonencode(var.release)
    app-release-previous = var.previous_release == null ? "" : jsonencode(var.previous_release)
  } : { app-image = var.image })
  depends_on = [google_compute_router_nat.nat, google_compute_firewall.ingress, google_project_iam_member.runtime, google_artifact_registry_repository_iam_member.reader, google_secret_manager_secret_iam_member.reader, google_project_iam_member.inference, google_secret_manager_secret_version.sql, google_secret_manager_secret_iam_member.sql_app, google_secret_manager_secret_version.lab, google_secret_manager_secret_version.auth, google_secret_manager_secret_iam_member.lab_app, google_storage_bucket_iam_member.release_reader]
}
