CREATE TABLE IF NOT EXISTS "home_connections" (
	"owner_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"options" jsonb NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_connections_owner_id_property_id_pk" PRIMARY KEY("owner_id","property_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "home_connections" ADD CONSTRAINT "home_connections_owner_id_property_id_home_properties_owner_id_id_fk" FOREIGN KEY ("owner_id","property_id") REFERENCES "public"."home_properties"("owner_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
