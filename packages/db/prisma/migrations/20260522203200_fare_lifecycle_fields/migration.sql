-- Phase 2 of fare-lifecycle: columns, default, audit table, and data backfill.
-- Safe to use the new enum values here because phase 1 already committed them.

-- ─── New columns on fare_results ────────────────────────────────────────────
ALTER TABLE "fare_results"
  ADD COLUMN     "classificationReason"  TEXT,
  ADD COLUMN     "lastVerificationPrice" DECIMAL(10,2),
  ADD COLUMN     "lastVerifiedAt"        TIMESTAMP(3),
  ADD COLUMN     "nextVerificationAt"    TIMESTAMP(3),
  ADD COLUMN     "priceChangedCount"     INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN     "rawPayload"            JSONB,
  ADD COLUMN     "verificationCount"     INTEGER NOT NULL DEFAULT 0;

-- ─── Status default: new fares start as CANDIDATE ──────────────────────────
ALTER TABLE "fare_results" ALTER COLUMN "status" SET DEFAULT 'CANDIDATE';

-- ─── Audit trail table ─────────────────────────────────────────────────────
CREATE TABLE "fare_state_changes" (
    "id"           TEXT NOT NULL,
    "fareResultId" TEXT NOT NULL,
    "fromStatus"   "FareStatus",
    "toStatus"     "FareStatus" NOT NULL,
    "fromPrice"    DECIMAL(10,2),
    "toPrice"      DECIMAL(10,2),
    "reason"       TEXT NOT NULL,
    "changedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fare_state_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fare_state_changes_fareResultId_changedAt_idx"
  ON "fare_state_changes"("fareResultId", "changedAt");

ALTER TABLE "fare_state_changes"
  ADD CONSTRAINT "fare_state_changes_fareResultId_fkey"
  FOREIGN KEY ("fareResultId") REFERENCES "fare_results"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Indexes for verifier / reaper queries ─────────────────────────────────
CREATE INDEX "fare_results_nextVerificationAt_status_idx"
  ON "fare_results"("nextVerificationAt", "status");

CREATE INDEX "fare_results_status_lastVerifiedAt_idx"
  ON "fare_results"("status", "lastVerifiedAt");

-- ─── Data backfill ─────────────────────────────────────────────────────────
-- Map legacy status values onto the new lifecycle:
--   UNVERIFIED  → CANDIDATE
--   ACTIVE      → VERIFIED  (Ryanair adapter writes ACTIVE; same meaning)
--   REVALIDATED → VERIFIED
-- We keep the legacy enum values in the type for safety, but no row should
-- end up with them after this migration.

UPDATE "fare_results" SET "status" = 'CANDIDATE'  WHERE "status" = 'UNVERIFIED';
UPDATE "fare_results" SET "status" = 'VERIFIED'   WHERE "status" IN ('ACTIVE', 'REVALIDATED');

-- Copy existing verifiedAt into lastVerifiedAt so the verifier knows when
-- existing rows were last confirmed.
UPDATE "fare_results"
  SET "lastVerifiedAt" = "verifiedAt"
  WHERE "verifiedAt" IS NOT NULL AND "lastVerifiedAt" IS NULL;

-- Bootstrap nextVerificationAt for every existing row so the verifier
-- picks them up in the next cycle. Spread across 60 minutes to avoid
-- a thundering herd on the first run.
UPDATE "fare_results"
  SET "nextVerificationAt" = CURRENT_TIMESTAMP + (RANDOM() * INTERVAL '60 minutes')
  WHERE "nextVerificationAt" IS NULL
    AND "status" IN ('CANDIDATE', 'VERIFIED');
