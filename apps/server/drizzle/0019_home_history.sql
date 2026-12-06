ALTER TABLE "home_books" ADD COLUMN "activity" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "home_properties" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;