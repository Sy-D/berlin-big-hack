import { z } from "zod";

// Shared by the auth e2e server, its Playwright config and its tests.
export const authPort = 4192;
// http://localhost is a secure context, so the Secure __Host- session cookie round-trips.
export const authOrigin = `http://localhost:${authPort}`;
export const credentialsDirectory = "node_modules/.cache/auth-e2e";
export const credentialsFile = `${credentialsDirectory}/credentials.json`;
/** The code the stand-in SMS/WhatsApp provider accepts. */
export const guestCode = "123456";

const account = z.strictObject({
  email: z.email(),
  password: z.string().min(12),
  totpSecret: z.string().min(16),
});

export const credentialsSchema = z.strictObject({
  staff: account,
  // A second staff account for the dialog test, so it does not wait for the first one's codes.
  operator: account,
  technician: account,
  invited: account.omit({ totpSecret: true }),
  ticketId: z.uuid(),
  unitId: z.uuid(),
  guestToken: z.string().min(1),
  keyBoxCode: z.string().regex(/^\d{6}$/),
});
