CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caseId" uuid NOT NULL,
	"ticketId" uuid,
	"eventId" uuid NOT NULL,
	"kind" text NOT NULL,
	"unitIds" uuid[],
	"stepId" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"decidedBy" text,
	"decidedAt" timestamp with time zone,
	"seed" text,
	CONSTRAINT "approval_target" CHECK (
    ("approvals"."kind" = 'scope' and "approvals"."ticketId" is not null and "approvals"."unitIds" is not null and "approvals"."stepId" is null)
    or ("approvals"."kind" = 'action' and "approvals"."stepId" is not null and "approvals"."unitIds" is null)
  )
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"seed" text
);
--> statement-breakpoint
CREATE TABLE "case_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigserial NOT NULL,
	"caseId" uuid NOT NULL,
	"ticketId" uuid,
	"kind" text NOT NULL,
	"causedBy" uuid,
	"because" text NOT NULL,
	"actorId" text,
	"occurredAt" timestamp with time zone NOT NULL,
	"guestText" text,
	"stepId" text,
	"seed" text,
	CONSTRAINT "case_events_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "case_events_because" CHECK (length(trim("case_events"."because")) > 0 and "case_events"."because" !~ '[[:cntrl:]]')
);
--> statement-breakpoint
CREATE TABLE "case_tickets" (
	"caseId" uuid NOT NULL,
	"ticketId" uuid NOT NULL,
	"linkedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"seed" text,
	CONSTRAINT "case_tickets_caseId_ticketId_pk" PRIMARY KEY("caseId","ticketId")
);
--> statement-breakpoint
CREATE TABLE "cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservationId" uuid NOT NULL,
	"requestId" uuid NOT NULL,
	"caseType" text,
	"playbookVersion" integer,
	"message" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reportedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"seed" text,
	CONSTRAINT "cases_reservationId_requestId_unique" UNIQUE("reservationId","requestId")
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unitId" uuid NOT NULL,
	"phone" text NOT NULL,
	"channel" text NOT NULL,
	"guestTokenHash" text NOT NULL,
	"guestTokenExpiresAt" timestamp with time zone NOT NULL,
	"seed" text,
	CONSTRAINT "reservations_guestTokenHash_unique" UNIQUE("guestTokenHash")
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"buildingId" uuid NOT NULL,
	"scope" text NOT NULL,
	"ownerTeam" text NOT NULL,
	"waitingOn" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"title" text NOT NULL,
	"assigneeId" text,
	"openedAt" timestamp with time zone NOT NULL,
	"acknowledgedAt" timestamp with time zone,
	"ackDueAt" timestamp with time zone NOT NULL,
	"resolveDueAt" timestamp with time zone NOT NULL,
	"dueAt" timestamp with time zone NOT NULL,
	"seed" text
);
--> statement-breakpoint
CREATE TABLE "units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"buildingId" uuid NOT NULL,
	"label" text NOT NULL,
	"riserId" uuid,
	"uplinkId" uuid,
	"seed" text,
	CONSTRAINT "units_buildingId_label_unique" UNIQUE("buildingId","label")
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_caseId_cases_id_fk" FOREIGN KEY ("caseId") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_ticketId_tickets_id_fk" FOREIGN KEY ("ticketId") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_eventId_case_events_id_fk" FOREIGN KEY ("eventId") REFERENCES "public"."case_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_caseId_cases_id_fk" FOREIGN KEY ("caseId") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_ticketId_tickets_id_fk" FOREIGN KEY ("ticketId") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_causedBy_case_events_id_fk" FOREIGN KEY ("causedBy") REFERENCES "public"."case_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_tickets" ADD CONSTRAINT "case_tickets_caseId_cases_id_fk" FOREIGN KEY ("caseId") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_tickets" ADD CONSTRAINT "case_tickets_ticketId_tickets_id_fk" FOREIGN KEY ("ticketId") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_reservationId_reservations_id_fk" FOREIGN KEY ("reservationId") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_unitId_units_id_fk" FOREIGN KEY ("unitId") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_buildingId_buildings_id_fk" FOREIGN KEY ("buildingId") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "units" ADD CONSTRAINT "units_buildingId_buildings_id_fk" FOREIGN KEY ("buildingId") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_pending_approval_per_case" ON "approvals" USING btree ("caseId") WHERE "approvals"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "case_events_caseId_sequence_index" ON "case_events" USING btree ("caseId","sequence");--> statement-breakpoint
CREATE INDEX "case_events_ticketId_sequence_index" ON "case_events" USING btree ("ticketId","sequence");--> statement-breakpoint
CREATE INDEX "case_tickets_ticketId_index" ON "case_tickets" USING btree ("ticketId");--> statement-breakpoint
CREATE INDEX "tickets_buildingId_index" ON "tickets" USING btree ("buildingId");
--> statement-breakpoint
CREATE FUNCTION reject_case_event_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'case_events is append-only' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER case_events_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON case_events
FOR EACH STATEMENT EXECUTE FUNCTION reject_case_event_change();
