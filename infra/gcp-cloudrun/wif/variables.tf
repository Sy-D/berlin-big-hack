variable "project_id" {
  description = "Google Cloud project ID for WIF and Artifact Registry."
  type        = string
}

variable "region" {
  description = "Artifact Registry region. Match the Cloud Run stack."
  type        = string
  default     = "europe-west3"
}

variable "name" {
  description = "Resource prefix. Match the Cloud Run stack."
  type        = string
  default     = "berlin-demo"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}[a-z0-9]$", var.name))
    error_message = "Use 3–17 lowercase letters, digits and hyphens, starting with a letter and ending with an alphanumeric character."
  }
}

variable "github_owner_id" {
  description = "Immutable numeric ID of the GitHub organization or user that owns the repository."
  type        = string

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.github_owner_id))
    error_message = "Use the numeric GitHub owner ID."
  }
}

variable "github_repository_id" {
  description = "Immutable numeric ID of the GitHub repository."
  type        = string

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.github_repository_id))
    error_message = "Use the numeric GitHub repository ID."
  }
}
