CREATE TABLE IF NOT EXISTS "home_goal_links" (
	"owner_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	CONSTRAINT "home_goal_links_owner_id_property_id_task_id_pk" PRIMARY KEY("owner_id","property_id","task_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "home_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projection_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"event" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "home_projections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"desired" jsonb,
	"version" integer NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_goal_links" ADD CONSTRAINT "home_goal_links_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_goal_links" ADD CONSTRAINT "home_goal_links_owner_id_property_id_home_properties_owner_id_id_fk" FOREIGN KEY ("owner_id","property_id") REFERENCES "public"."home_properties"("owner_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_outbox" ADD CONSTRAINT "home_outbox_projection_id_home_projections_id_fk" FOREIGN KEY ("projection_id") REFERENCES "public"."home_projections"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_projections" ADD CONSTRAINT "home_projections_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "home_event_version" ON "home_outbox" USING btree ("projection_id","version");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "home_event_ready" ON "home_outbox" USING btree ("status","next_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "home_projection_source" ON "home_projections" USING btree ("owner_id","property_id","subject_id");