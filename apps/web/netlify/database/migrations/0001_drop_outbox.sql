-- Generated from packages/db/migrations/0001_drop_outbox.sql by `pnpm db:netlify-migrations`. Do not edit.
DROP TABLE IF EXISTS "outbox_events" CASCADE;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."outbox_status";
