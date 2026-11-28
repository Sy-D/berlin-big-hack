variable "project_id" {
  description = "Billing-enabled Google Cloud project ID for the application stack."
  type        = string
}

variable "region" {
  description = "Cloud Run and Cloud SQL region. Match the WIF root."
  type        = string
  default     = "europe-west3"
}

variable "name" {
  description = "Resource prefix. Match the WIF root and keep it short enough for IAM database user names."
  type        = string
  default     = "berlin-demo"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}[a-z0-9]$", var.name))
    error_message = "Use 3–17 lowercase letters, digits and hyphens, starting with a letter and ending with an alphanumeric character."
  }
}

variable "domain" {
  description = "Public DNS name for the Google-managed HTTPS certificate."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.domain))
    error_message = "Use a lowercase fully qualified DNS name without a trailing dot."
  }
}

variable "image" {
  description = "Application or placeholder image in the WIF root's Artifact Registry, pinned to its SHA-256 digest."
  type        = string

  validation {
    condition = (
      startswith(var.image, "${var.region}-docker.pkg.dev/${var.project_id}/${var.name}/")
      && can(regex("/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}$", var.image))
      && length(split(":", var.image)) == 2
    )
    error_message = "Use an image from the matching Artifact Registry repository, with @sha256 followed by 64 lowercase hex characters."
  }
}

variable "run_subnet_cidr" {
  description = "Dedicated Direct VPC egress IPv4 subnet. Use /26 or larger with unused space for rolling revisions."
  type        = string
  default     = "10.10.0.0/26"
}

variable "sql_private_service_address" {
  description = "Base IPv4 address of the /24 private services access allocation. It must be unused and distinct from the Run subnet."
  type        = string
  default     = "10.20.0.0"
}

variable "sql_tier" {
  description = "Cloud SQL Enterprise machine type."
  type        = string
  default     = "db-custom-1-3840"
}

variable "sql_availability_type" {
  description = "Cloud SQL availability type. REGIONAL provides high availability at higher cost."
  type        = string
  default     = "ZONAL"

  validation {
    condition     = contains(["ZONAL", "REGIONAL"], var.sql_availability_type)
    error_message = "Use ZONAL or REGIONAL."
  }
}

variable "enable_deletion_protection" {
  description = "Protect Cloud Run in OpenTofu and the database in OpenTofu and Cloud SQL. Disable only during intentional teardown."
  type        = bool
  default     = true
}

variable "sql_query_insights" {
  description = "Enable Query Insights. Disable to avoid collection of normalized query text."
  type        = bool
  default     = true
}

variable "max_instances" {
  description = "Cloud Run maximum instances at service and revision level."
  type        = number
  default     = 3

  validation {
    condition     = floor(var.max_instances) == var.max_instances && var.max_instances >= 1 && var.max_instances <= 10
    error_message = "Use an integer from 1 through 10."
  }
}

variable "secret_versions" {
  description = "App environment variable names mapped to numeric versions of same-named Secret Manager secrets. An empty map supports the placeholder."
  type        = map(string)
  default     = {}

  validation {
    condition = alltrue([
      for env, version in var.secret_versions :
      can(regex("^[A-Z][A-Z0-9_]*$", env))
      && !startswith(env, "GOOGLE_")
      && !startswith(env, "K_")
      && !contains(["PORT", "APP_ORIGIN", "VERTEX_PROJECT", "VERTEX_LOCATION", "DB_INSTANCE", "DB_USER", "DB_NAME"], env)
      && can(regex("^[1-9][0-9]*$", version))
    ])
    error_message = "Use uppercase app environment names outside the reserved names and numeric Secret Manager versions."
  }
}

variable "edge_requests_per_minute" {
  description = "Cloud Armor requests permitted per source IP per 60 seconds before throttling."
  type        = number
  default     = 120

  validation {
    condition     = floor(var.edge_requests_per_minute) == var.edge_requests_per_minute && var.edge_requests_per_minute >= 1 && var.edge_requests_per_minute <= 10000
    error_message = "Use an integer from 1 through 10000."
  }
}

variable "notification_email" {
  description = "Monitored operations email address for security incidents and budget notices."
  type        = string
}

variable "billing_account_id" {
  description = "Billing account ID for the project-scoped budget."
  type        = string
}

variable "budget_units" {
  description = "Monthly budget in whole units of the billing account currency."
  type        = number
  default     = 120

  validation {
    condition     = var.budget_units > 0 && floor(var.budget_units) == var.budget_units
    error_message = "Use a positive whole number of currency units."
  }
}

variable "enable_org_policies" {
  description = "Apply project-level key, SQL public-IP and Cloud Run ingress constraints. Requires organization policy permissions."
  type        = bool
  default     = false
}
