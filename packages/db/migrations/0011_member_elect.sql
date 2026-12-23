CREATE TABLE "member_elect" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "member_elect_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"congress" integer NOT NULL,
	"state" text NOT NULL,
	"district" integer NOT NULL,
	"bioguide_id" text NOT NULL,
	"full_name" text NOT NULL,
	"party" text NOT NULL,
	"elected_on" date NOT NULL,
	"source_url" text NOT NULL,
	"published_on" date NOT NULL,
	"source_id" text NOT NULL,
	"source_key" text NOT NULL,
	"ingest_run_id" integer NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "member_elect_natural_key" UNIQUE("congress","state","district")
);
--> statement-breakpoint
ALTER TABLE "member_elect" ADD CONSTRAINT "member_elect_source_id_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."source"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_elect" ADD CONSTRAINT "member_elect_ingest_run_id_ingest_run_id_fk" FOREIGN KEY ("ingest_run_id") REFERENCES "public"."ingest_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_elect_source_idx" ON "member_elect" USING btree ("source_id","source_key");--> statement-breakpoint
CREATE INDEX "member_elect_ingest_run_idx" ON "member_elect" USING btree ("ingest_run_id");