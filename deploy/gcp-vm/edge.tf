resource "google_compute_security_policy" "edge" {
  name = "gce-edge"
  advanced_options_config { json_parsing = "STANDARD" }
  dynamic "rule" {
    for_each = { 1000 = "sqli", 1010 = "xss", 1020 = "lfi", 1030 = "rce" }
    content {
      priority = tonumber(rule.key)
      action   = "deny(403)"
      match {
        expr { expression = "evaluatePreconfiguredWaf('${rule.value}-v33-stable', {'sensitivity': 1})" }
      }
    }
  }
  rule {
    priority = 2000
    action   = "throttle"
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 1000
        interval_sec = 60
      }
    }
  }
  # The catch-all throttle currently matches before this required default rule.
  rule {
    priority = 2147483647
    action   = "deny(403)"
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
  }
}
resource "google_compute_instance_group" "app" {
  name      = "gce-app"
  zone      = var.zone
  instances = [google_compute_instance.host["app"].id]
  named_port {
    name = "http"
    port = 8080
  }
}
resource "google_compute_health_check" "app" {
  name = "gce-app"
  http_health_check {
    port         = 8080
    request_path = "/"
  }
}
resource "google_compute_backend_service" "app" {
  name                  = "gce-app"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTP"
  port_name             = "http"
  health_checks         = [google_compute_health_check.app.id]
  security_policy       = google_compute_security_policy.edge.id
  # The app keys its per-IP quotas on this header (EDGE_IP_HEADER). A client-supplied copy cannot
  # name another address: the API treats any value that is not a single IP as the shared bucket.
  custom_request_headers = ["X-Client-Ip: {client_ip_address}"]
  backend { group = google_compute_instance_group.app.self_link }
  log_config {
    enable      = true
    sample_rate = 1
  }
}
resource "google_compute_url_map" "app" {
  name            = "gce-app"
  default_service = google_compute_backend_service.app.id
}
resource "google_compute_url_map" "redirect" {
  name = "gce-https-redirect"
  default_url_redirect {
    https_redirect = true
    strip_query    = false
    host_redirect  = var.domain
  }
}
resource "google_compute_managed_ssl_certificate" "app" {
  name = "gce-app-cert"
  managed { domains = [var.domain] }
}
resource "google_compute_ssl_policy" "modern" {
  name            = "gce-modern-tls"
  profile         = "RESTRICTED"
  min_tls_version = "TLS_1_2"
}
resource "google_compute_target_https_proxy" "app" {
  name             = "gce-app"
  url_map          = google_compute_url_map.app.id
  ssl_certificates = [google_compute_managed_ssl_certificate.app.id]
  ssl_policy       = google_compute_ssl_policy.modern.id
}
resource "google_compute_target_http_proxy" "redirect" {
  name    = "gce-redirect"
  url_map = google_compute_url_map.redirect.id
}
resource "google_compute_global_address" "edge" { name = "gce-edge" }
resource "google_compute_global_forwarding_rule" "edge" {
  for_each              = { "80" = google_compute_target_http_proxy.redirect.id, "443" = google_compute_target_https_proxy.app.id }
  name                  = "gce-edge-${each.key}"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.edge.address
  port_range            = each.key
  target                = each.value
}
output "edge_ip" { value = google_compute_global_address.edge.address }
