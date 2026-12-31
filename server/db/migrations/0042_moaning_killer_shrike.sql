CREATE TABLE "ops_samples" (
	"sampled_at" timestamp with time zone PRIMARY KEY NOT NULL,
	"disk_total" bigint,
	"disk_used" bigint,
	"memory_used" bigint,
	"swap_used" bigint,
	"load15" double precision,
	"breakdown" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ops_samples" ENABLE ROW LEVEL SECURITY;