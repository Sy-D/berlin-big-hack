import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
const id = () => text().primaryKey();
const time = () => timestamp({ withTimezone: true });
const dates = () => ({
  createdAt: time().defaultNow().notNull(),
  updatedAt: time().defaultNow().notNull(),
});
export const user = pgTable("staff_user", {
  id: id(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  twoFactorEnabled: boolean().default(false),
  ...dates(),
});
const owner = () =>
  text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
export const account = pgTable("staff_account", {
  id: id(),
  userId: owner(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  password: text(),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: time(),
  refreshTokenExpiresAt: time(),
  scope: text(),
  ...dates(),
});
export const session = pgTable("auth_session", {
  id: id(),
  token: text().notNull().unique(),
  userId: owner(),
  expiresAt: time().notNull(),
  ipAddress: text(),
  userAgent: text(),
  ...dates(),
});
export const verification = pgTable("auth_verification", {
  id: id(),
  identifier: text().notNull().unique(),
  value: text().notNull(),
  expiresAt: time().notNull(),
  ...dates(),
});
export const twoFactor = pgTable("staff_totp", {
  id: id(),
  userId: owner().unique(),
  secret: text().notNull(),
  backupCodes: text().notNull(),
  pendingSecret: text(),
  lastTotpStep: integer("last_totp_step"),
  verified: boolean().default(true),
  failedVerificationCount: integer().default(0),
  lockedUntil: time(),
});
export const phoneFactor = pgTable("staff_phone_factor", {
  userId: owner().primaryKey(),
  phone: text().notNull(),
  channel: text({ enum: ["sms", "whatsapp"] }).notNull(),
});
export const staffSession = pgTable("staff_session", {
  id: id(),
  userId: owner(),
  state: text({ enum: ["enroll_required", "mfa_pending", "full"] }).notNull(),
  pendingCookie: text(),
  expiresAt: time().notNull(),
});
export const challenge = pgTable(
  "verify_challenge",
  {
    id: id(),
    subject: text().notNull(),
    sessionId: text().notNull(),
    purpose: text({ enum: ["staff_mfa", "guest_step_up", "phone_enrollment"] }).notNull(),
    destination: text().notNull(),
    providerId: text(),
    createdAt: time().defaultNow().notNull(),
    expiresAt: time().notNull(),
    busy: boolean().default(false).notNull(),
    attempts: integer().default(0).notNull(),
    active: boolean().default(true).notNull(),
  },
  (t) => [
    uniqueIndex("one_active_destination")
      .on(t.destination)
      .where(sql`${t.active}`),
  ],
);
export const spend = pgTable(
  "verify_spend",
  { day: date().notNull(), bucket: text().notNull(), count: integer().default(0).notNull() },
  (t) => [primaryKey({ columns: [t.day, t.bucket] })],
);

export const loginQuota = pgTable("login_quota", {
  bucket: text().primaryKey(),
  expiresAt: time().notNull(),
  count: integer().notNull(),
});

export * from "./cases";
