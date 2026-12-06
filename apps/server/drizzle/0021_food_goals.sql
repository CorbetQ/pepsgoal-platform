ALTER TABLE food_households ADD COLUMN cooking_goal uuid REFERENCES goals(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE food_outbox ADD COLUMN state text NOT NULL DEFAULT 'local',
 ADD COLUMN attempts integer NOT NULL DEFAULT 0, ADD COLUMN next_at timestamptz NOT NULL DEFAULT now();
--> statement-breakpoint
CREATE INDEX food_outbox_ready ON food_outbox(next_at) WHERE state='pending';
--> statement-breakpoint
CREATE TABLE food_goal_progress (
 household uuid REFERENCES food_households ON DELETE CASCADE, meal uuid NOT NULL, goal uuid REFERENCES goals ON DELETE CASCADE,
 checkin uuid NOT NULL DEFAULT gen_random_uuid(), day date NOT NULL, active boolean NOT NULL DEFAULT true, PRIMARY KEY(household,meal), UNIQUE(checkin)
);
