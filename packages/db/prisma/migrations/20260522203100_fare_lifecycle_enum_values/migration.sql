-- Phase 1 of fare-lifecycle: add new enum values.
-- Postgres requires new enum values to be committed before they can be used,
-- so this migration only contains the ADD VALUE statements.
-- The next migration uses the new values (default, data backfill).

ALTER TYPE "FareStatus" ADD VALUE IF NOT EXISTS 'CANDIDATE';
ALTER TYPE "FareStatus" ADD VALUE IF NOT EXISTS 'VERIFIED';
ALTER TYPE "FareStatus" ADD VALUE IF NOT EXISTS 'STALE';
ALTER TYPE "FareStatus" ADD VALUE IF NOT EXISTS 'INCONSISTENT';
