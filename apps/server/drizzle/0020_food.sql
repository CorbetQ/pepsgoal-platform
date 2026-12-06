CREATE TABLE food_households (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 book jsonb NOT NULL, version integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE food_members (
 household uuid REFERENCES food_households ON DELETE CASCADE, member uuid REFERENCES users ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('lecture','édition')), accepted boolean NOT NULL DEFAULT false, PRIMARY KEY(household,member)
);
--> statement-breakpoint
CREATE INDEX food_member_idx ON food_members(member);
--> statement-breakpoint
CREATE TABLE food_operations (
 household uuid REFERENCES food_households ON DELETE CASCADE, op_id uuid NOT NULL, actor uuid REFERENCES users ON DELETE CASCADE,
 request jsonb NOT NULL, version integer NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(household,op_id)
);
--> statement-breakpoint
CREATE TABLE food_outbox (
 event_id uuid PRIMARY KEY, household uuid REFERENCES food_households ON DELETE CASCADE,
 event_type text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), correlation_id uuid NOT NULL, payload jsonb NOT NULL
);
