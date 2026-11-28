CREATE TABLE "login_quota" (
	"bucket" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "verify_challenge" ADD COLUMN "busy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_totp" ADD COLUMN "pendingSecret" text;--> statement-breakpoint
ALTER TABLE "staff_totp" ADD COLUMN "last_totp_step" integer;