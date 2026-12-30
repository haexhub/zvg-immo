CREATE TABLE "auction_results" (
	"platform" text NOT NULL,
	"external_id" text NOT NULL,
	"outcome" text,
	"price" numeric,
	"currency" text,
	"rental" boolean DEFAULT false NOT NULL,
	"incl_extras" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"next_check_at" timestamp with time zone,
	CONSTRAINT "auction_results_platform_external_id_pk" PRIMARY KEY("platform","external_id")
);
--> statement-breakpoint
ALTER TABLE "auction_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auction_results" ADD CONSTRAINT "fk_auction_results_auction" FOREIGN KEY ("platform","external_id") REFERENCES "public"."auctions"("platform","external_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_auction_results_due" ON "auction_results" USING btree ("next_check_at");