ALTER TABLE "brief_items" ALTER COLUMN "why" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "brief_items" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "brief_items" ADD COLUMN "line" text;