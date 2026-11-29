import { z } from "zod";
export const configSchema = z.object({
  API_HOST: z.union([z.ipv4(), z.ipv6(), z.hostname()]).default("0.0.0.0"),
  DEMO_KEY_BOX_CODE: z
    .string()
    .regex(/^\d{4,8}$/)
    .optional(),
  STAFF_2FA_MOCK_CODE: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  DATABASE_URL: z.url(),
  AUTH_ORIGIN: z.url({ protocol: /^https$/ }).refine((s) => new URL(s).origin === s),
  AUTH_SECRET: z.string().min(32),
  EDGE_IP_HEADER: z
    .string()
    .regex(/^[a-z][a-z0-9-]+$/)
    .refine((h) => !["forwarded", "x-forwarded-for"].includes(h)),
  VONAGE_APPLICATION_ID: z.uuid(),
  VONAGE_PRIVATE_KEY: z.string().min(1),
  SMS_COUNTRIES: z
    .string()
    .regex(/^[A-Z]{2}(,[A-Z]{2})*$/)
    .default("DE"),
  SMS_ACCOUNT_CAP: z.coerce.number().int().positive().default(5),
  SMS_DESTINATION_CAP: z.coerce.number().int().positive().default(5),
  SMS_IP_CAP: z.coerce.number().int().positive().default(20),
  SMS_GLOBAL_CAP: z.coerce.number().int().positive().default(100),
});
