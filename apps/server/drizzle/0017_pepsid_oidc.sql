CREATE TABLE IF NOT EXISTS "peps_auth_flows" (
	"id" text PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"nonce" text NOT NULL,
	"verifier" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "peps_identities" (
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "peps_identities_issuer_subject_pk" PRIMARY KEY("issuer","subject")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "peps_identities" ADD CONSTRAINT "peps_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "peps_auth_expiry" ON "peps_auth_flows" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "peps_identity_user_issuer" ON "peps_identities" USING btree ("user_id","issuer");