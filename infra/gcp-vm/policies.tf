module "project_policies" {
  source     = "./org-policy"
  count      = var.enforce_org_policies ? 1 : 0
  project_id = var.project_id
}
