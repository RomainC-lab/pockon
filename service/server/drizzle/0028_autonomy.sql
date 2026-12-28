ALTER TABLE "brain" ALTER COLUMN "can" SET DEFAULT '{"read":"free","write":"free","run":"free","install":"free","net":"free","danger":"ask"}'::jsonb;--> statement-breakpoint
-- Asking at each step was the default for one day, and the owner found it unbearable. What was turned off stays off.
UPDATE "brain" SET "can" = (SELECT jsonb_object_agg("key", CASE WHEN "value" IN ('"ask"'::jsonb, '"task"'::jsonb) THEN '"free"'::jsonb ELSE "value" END) FROM jsonb_each("can")) || '{"danger":"ask"}'::jsonb;
