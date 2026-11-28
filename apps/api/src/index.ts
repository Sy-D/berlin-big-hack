import { connect } from "@spare-key/db";
import { z } from "zod";
import { createApp } from "./app";
import { vonage } from "./verify";
const config = z
  .object({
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
  })
  .parse(process.env);
export default createApp({
  db: connect(config.DATABASE_URL),
  origin: config.AUTH_ORIGIN,
  secret: config.AUTH_SECRET,
  edgeHeader: config.EDGE_IP_HEADER,
  countries: config.SMS_COUNTRIES.split(","),
  limits: {
    account: config.SMS_ACCOUNT_CAP,
    destination: config.SMS_DESTINATION_CAP,
    ip: config.SMS_IP_CAP,
    global: config.SMS_GLOBAL_CAP,
  },
  provider: vonage(config.VONAGE_APPLICATION_ID, config.VONAGE_PRIVATE_KEY),
  guest: {
    resolve: async () => null,
    keyBox: async () => {
      throw new Error("Reservation store unavailable");
    },
  },
});
