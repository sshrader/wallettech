ALTER TABLE "wallets" ADD COLUMN "balance_lamports" bigint;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "balance_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "balance_error" text;