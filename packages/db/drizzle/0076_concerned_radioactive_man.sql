CREATE TABLE "streams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"kind" text DEFAULT 'web' NOT NULL,
	"origins" text[] DEFAULT '{}'::text[] NOT NULL,
	"color" text DEFAULT '#f64838' NOT NULL,
	"last_event_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "stream_id" uuid;--> statement-breakpoint
ALTER TABLE "user_events" ADD COLUMN "stream_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "streams_slug_live_idx" ON "streams" USING btree ("slug") WHERE archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "streams_archived_at_idx" ON "streams" USING btree ("archived_at");--> statement-breakpoint
CREATE INDEX "api_keys_stream_id_idx" ON "api_keys" USING btree ("stream_id") WHERE stream_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_events_stream_occurred_idx" ON "user_events" USING btree ("stream_id","occurred_at") WHERE stream_id IS NOT NULL;