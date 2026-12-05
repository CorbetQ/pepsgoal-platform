CREATE TABLE IF NOT EXISTS "home_files" (
	"owner_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"mime" text NOT NULL,
	"content" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_files_owner_id_property_id_document_id_pk" PRIMARY KEY("owner_id","property_id","document_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "suite_preferences" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"home_summary" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_files" ADD CONSTRAINT "home_files_owner_id_property_id_home_properties_owner_id_id_fk" FOREIGN KEY ("owner_id","property_id") REFERENCES "public"."home_properties"("owner_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "suite_preferences" ADD CONSTRAINT "suite_preferences_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
