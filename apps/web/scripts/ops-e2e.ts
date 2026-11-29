import { z } from "zod";

// Shared by the operator board e2e server, its Playwright config and its test.
export const opsPort = 4191;
export const opsOrigin = `http://localhost:${opsPort}`;
export const technicianName = "Demo technician";
export const credentialsDirectory = "node_modules/.cache/ops-e2e";
export const credentialsFile = `${credentialsDirectory}/credentials.json`;

export const credentialsSchema = z.strictObject({
  email: z.email(),
  password: z.string().min(12),
  totpSecret: z.string().min(16),
  guestA: z.string().min(1),
  guestB: z.string().min(1),
});
