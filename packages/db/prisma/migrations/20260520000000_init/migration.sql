-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CabinClass" AS ENUM ('ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST');

-- CreateEnum
CREATE TYPE "TripType" AS ENUM ('ONE_WAY', 'ROUND_TRIP', 'MULTI_CITY');

-- CreateEnum
CREATE TYPE "FareStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'UNVERIFIED', 'REVALIDATED', 'POSSIBLE_ERROR', 'LOW_CONFIDENCE', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "AdapterStatus" AS ENUM ('MOCK', 'ACTIVE', 'PAUSED', 'DISABLED', 'DO_NOT_USE');

-- CreateEnum
CREATE TYPE "SourceAccessStatus" AS ENUM ('ALLOWED', 'LIMITED', 'MANUAL_ONLY', 'DISABLED', 'DO_NOT_USE');

-- CreateEnum
CREATE TYPE "SearchJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AlertLevel" AS ENUM ('NORMAL', 'STRONG', 'EXCELLENT', 'RARE', 'REVIEW_BEFORE_BUY');

-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('LIKED', 'DISLIKED', 'IRRELEVANT', 'GOOD_PRICE_BAD_FLIGHT', 'BAD_DESTINATION', 'BAD_AIRPORT', 'NO_BAGGAGE_NOT_USEFUL', 'EXCELLENT_ALERT', 'WEAK_ALERT');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Lisbon',
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "defaultOriginAirport" TEXT,
    "maxStops" INTEGER NOT NULL DEFAULT 1,
    "maxTravelDurationHours" INTEGER,
    "preferDirectFlights" BOOLEAN NOT NULL DEFAULT false,
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "tripType" "TripType" NOT NULL DEFAULT 'ROUND_TRIP',
    "minTripDays" INTEGER,
    "maxTripDays" INTEGER,
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "infants" INTEGER NOT NULL DEFAULT 0,
    "includedAirlines" TEXT[],
    "excludedAirlines" TEXT[],
    "excludedAirports" TEXT[],
    "notifyOnExpiry" BOOLEAN NOT NULL DEFAULT true,
    "minAlertScore" DOUBLE PRECISION NOT NULL DEFAULT 70.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_connections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "username" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telegram_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_budgets" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL DEFAULT 'global',
    "maxJobsPerDay" INTEGER NOT NULL DEFAULT 100,
    "maxPlaywrightPerDay" INTEGER NOT NULL DEFAULT 0,
    "maxAiCallsPerDay" INTEGER NOT NULL DEFAULT 0,
    "maxProxyRequestsPerDay" INTEGER NOT NULL DEFAULT 0,
    "currentDayJobs" INTEGER NOT NULL DEFAULT 0,
    "currentDayPlaywright" INTEGER NOT NULL DEFAULT 0,
    "currentDayAiCalls" INTEGER NOT NULL DEFAULT 0,
    "currentDayProxy" INTEGER NOT NULL DEFAULT 0,
    "resetAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scan_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "airports" (
    "iataCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,

    CONSTRAINT "airports_pkey" PRIMARY KEY ("iataCode")
);

-- CreateTable
CREATE TABLE "airlines" (
    "iataCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "isLowCost" BOOLEAN NOT NULL DEFAULT false,
    "hasFreeBag" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "airlines_pkey" PRIMARY KEY ("iataCode")
);

-- CreateTable
CREATE TABLE "routes" (
    "id" TEXT NOT NULL,
    "originCode" TEXT NOT NULL,
    "destinationCode" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastScannedAt" TIMESTAMP(3),
    "scanIntervalMin" INTEGER NOT NULL DEFAULT 360,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_adapters" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "baseUrl" TEXT,
    "status" "AdapterStatus" NOT NULL DEFAULT 'MOCK',
    "accessStatus" "SourceAccessStatus" NOT NULL DEFAULT 'ALLOWED',
    "requiresLogin" BOOLEAN NOT NULL DEFAULT false,
    "requiresProxy" BOOLEAN NOT NULL DEFAULT false,
    "usesPlaywright" BOOLEAN NOT NULL DEFAULT false,
    "rateLimit" INTEGER,
    "avgResponseMs" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "source_adapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_compliance_records" (
    "id" TEXT NOT NULL,
    "adapterId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedBy" TEXT,
    "termsUrl" TEXT,
    "scrapingAllowed" BOOLEAN NOT NULL,
    "robotsTxtUrl" TEXT,
    "robotsTxtResult" TEXT,
    "notes" TEXT,

    CONSTRAINT "source_compliance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_jobs" (
    "id" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "adapterId" TEXT NOT NULL,
    "status" "SearchJobStatus" NOT NULL DEFAULT 'PENDING',
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "tripType" "TripType" NOT NULL DEFAULT 'ROUND_TRIP',
    "departureDateMin" TIMESTAMP(3) NOT NULL,
    "departureDateMax" TIMESTAMP(3) NOT NULL,
    "returnDateMin" TIMESTAMP(3),
    "returnDateMax" TIMESTAMP(3),
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "infants" INTEGER NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "resultsFound" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fare_results" (
    "id" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "jobId" TEXT,
    "airlineCode" TEXT NOT NULL,
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "tripType" "TripType" NOT NULL DEFAULT 'ROUND_TRIP',
    "departureAt" TIMESTAMP(3) NOT NULL,
    "returnAt" TIMESTAMP(3),
    "durationMinutes" INTEGER,
    "layoverMinutes" INTEGER,
    "stops" INTEGER NOT NULL DEFAULT 0,
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "priceEur" DECIMAL(10,2),
    "taxes" DECIMAL(10,2),
    "fees" DECIMAL(10,2),
    "includedBagKg" INTEGER,
    "deeplink" TEXT,
    "status" "FareStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "alertLevel" "AlertLevel" NOT NULL DEFAULT 'NORMAL',
    "resultHash" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "opportunityScore" DOUBLE PRECISION,
    "confidenceScore" DOUBLE PRECISION,
    "personalFitScore" DOUBLE PRECISION,
    "expiryRiskScore" DOUBLE PRECISION,
    "travelFriction" DOUBLE PRECISION,

    CONSTRAINT "fare_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fare_segments" (
    "id" TEXT NOT NULL,
    "fareId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "originCode" TEXT NOT NULL,
    "destinationCode" TEXT NOT NULL,
    "airlineCode" TEXT NOT NULL,
    "flightNumber" TEXT,
    "departureAt" TIMESTAMP(3) NOT NULL,
    "arrivalAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER,
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "aircraft" TEXT,

    CONSTRAINT "fare_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fare_snapshots" (
    "id" TEXT NOT NULL,
    "fareId" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "status" "FareStatus" NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fare_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_history" (
    "id" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "fareId" TEXT,
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "departureMonth" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlists" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "originCode" TEXT,
    "destinationCode" TEXT,
    "maxPrice" DECIMAL(10,2),
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "cabinClass" "CabinClass",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "watchlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_targets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "watchlistId" TEXT,
    "originCode" TEXT NOT NULL,
    "destinationCode" TEXT NOT NULL,
    "cabinClass" "CabinClass" NOT NULL DEFAULT 'ECONOMY',
    "maxPrice" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "departureDateMin" TIMESTAMP(3),
    "departureDateMax" TIMESTAMP(3),
    "minTripDays" INTEGER,
    "maxTripDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "triggeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_rules" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "watchlistId" TEXT,
    "name" TEXT NOT NULL,
    "minAlertLevel" "AlertLevel" NOT NULL DEFAULT 'STRONG',
    "minScore" DOUBLE PRECISION NOT NULL DEFAULT 70.0,
    "channels" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ruleId" TEXT,
    "fareId" TEXT,
    "channel" TEXT NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "dedupeHash" TEXT,
    "message" TEXT,
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_favorites" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fareId" TEXT NOT NULL,
    "note" TEXT,
    "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_favorites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_feedback" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fareId" TEXT NOT NULL,
    "type" "FeedbackType" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "silent_rejections" (
    "id" TEXT NOT NULL,
    "fareId" TEXT NOT NULL,
    "userId" TEXT,
    "reason" TEXT NOT NULL,
    "rejectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "silent_rejections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crawler_logs" (
    "id" TEXT NOT NULL,
    "adapterId" TEXT NOT NULL,
    "url" TEXT,
    "method" TEXT,
    "statusCode" INTEGER,
    "durationMs" INTEGER,
    "usedProxy" BOOLEAN NOT NULL DEFAULT false,
    "usedBrowser" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crawler_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_logs" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'error',
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "context" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adapter_health_checks" (
    "id" TEXT NOT NULL,
    "adapterId" TEXT NOT NULL,
    "isHealthy" BOOLEAN NOT NULL,
    "responseMs" INTEGER,
    "statusCode" INTEGER,
    "error" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adapter_health_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "key" TEXT NOT NULL,
    "value" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_userId_key" ON "user_preferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_connections_userId_key" ON "telegram_connections"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_connections_chatId_key" ON "telegram_connections"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "scan_budgets_userId_key" ON "scan_budgets"("userId");

-- CreateIndex
CREATE INDEX "routes_isActive_priority_idx" ON "routes"("isActive", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "routes_originCode_destinationCode_key" ON "routes"("originCode", "destinationCode");

-- CreateIndex
CREATE UNIQUE INDEX "source_adapters_name_key" ON "source_adapters"("name");

-- CreateIndex
CREATE INDEX "search_jobs_status_priority_idx" ON "search_jobs"("status", "priority");

-- CreateIndex
CREATE INDEX "search_jobs_routeId_status_idx" ON "search_jobs"("routeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fare_results_resultHash_key" ON "fare_results"("resultHash");

-- CreateIndex
CREATE INDEX "fare_results_routeId_departureAt_price_idx" ON "fare_results"("routeId", "departureAt", "price");

-- CreateIndex
CREATE INDEX "fare_results_status_alertLevel_idx" ON "fare_results"("status", "alertLevel");

-- CreateIndex
CREATE INDEX "fare_results_fetchedAt_idx" ON "fare_results"("fetchedAt");

-- CreateIndex
CREATE INDEX "fare_segments_fareId_sequence_idx" ON "fare_segments"("fareId", "sequence");

-- CreateIndex
CREATE INDEX "fare_snapshots_fareId_recordedAt_idx" ON "fare_snapshots"("fareId", "recordedAt");

-- CreateIndex
CREATE INDEX "price_history_routeId_departureMonth_cabinClass_idx" ON "price_history"("routeId", "departureMonth", "cabinClass");

-- CreateIndex
CREATE INDEX "price_history_recordedAt_idx" ON "price_history"("recordedAt");

-- CreateIndex
CREATE INDEX "watchlists_userId_isActive_idx" ON "watchlists"("userId", "isActive");

-- CreateIndex
CREATE INDEX "price_targets_userId_isActive_idx" ON "price_targets"("userId", "isActive");

-- CreateIndex
CREATE INDEX "price_targets_originCode_destinationCode_idx" ON "price_targets"("originCode", "destinationCode");

-- CreateIndex
CREATE INDEX "notification_rules_userId_isActive_idx" ON "notification_rules"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_dedupeHash_key" ON "notification_events"("dedupeHash");

-- CreateIndex
CREATE INDEX "notification_events_userId_status_idx" ON "notification_events"("userId", "status");

-- CreateIndex
CREATE INDEX "notification_events_createdAt_idx" ON "notification_events"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "user_favorites_userId_fareId_key" ON "user_favorites"("userId", "fareId");

-- CreateIndex
CREATE UNIQUE INDEX "user_feedback_userId_fareId_key" ON "user_feedback"("userId", "fareId");

-- CreateIndex
CREATE INDEX "crawler_logs_adapterId_createdAt_idx" ON "crawler_logs"("adapterId", "createdAt");

-- CreateIndex
CREATE INDEX "error_logs_source_createdAt_idx" ON "error_logs"("source", "createdAt");

-- CreateIndex
CREATE INDEX "error_logs_level_idx" ON "error_logs"("level");

-- CreateIndex
CREATE INDEX "adapter_health_checks_adapterId_checkedAt_idx" ON "adapter_health_checks"("adapterId", "checkedAt");

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_connections" ADD CONSTRAINT "telegram_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_budgets" ADD CONSTRAINT "scan_budgets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_originCode_fkey" FOREIGN KEY ("originCode") REFERENCES "airports"("iataCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_destinationCode_fkey" FOREIGN KEY ("destinationCode") REFERENCES "airports"("iataCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_compliance_records" ADD CONSTRAINT "source_compliance_records_adapterId_fkey" FOREIGN KEY ("adapterId") REFERENCES "source_adapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_jobs" ADD CONSTRAINT "search_jobs_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_jobs" ADD CONSTRAINT "search_jobs_adapterId_fkey" FOREIGN KEY ("adapterId") REFERENCES "source_adapters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_results" ADD CONSTRAINT "fare_results_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_results" ADD CONSTRAINT "fare_results_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "search_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_results" ADD CONSTRAINT "fare_results_airlineCode_fkey" FOREIGN KEY ("airlineCode") REFERENCES "airlines"("iataCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_segments" ADD CONSTRAINT "fare_segments_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_segments" ADD CONSTRAINT "fare_segments_airlineCode_fkey" FOREIGN KEY ("airlineCode") REFERENCES "airlines"("iataCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fare_snapshots" ADD CONSTRAINT "fare_snapshots_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_targets" ADD CONSTRAINT "price_targets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_targets" ADD CONSTRAINT "price_targets_watchlistId_fkey" FOREIGN KEY ("watchlistId") REFERENCES "watchlists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_watchlistId_fkey" FOREIGN KEY ("watchlistId") REFERENCES "watchlists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "notification_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_favorites" ADD CONSTRAINT "user_favorites_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_favorites" ADD CONSTRAINT "user_favorites_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_feedback" ADD CONSTRAINT "user_feedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_feedback" ADD CONSTRAINT "user_feedback_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "silent_rejections" ADD CONSTRAINT "silent_rejections_fareId_fkey" FOREIGN KEY ("fareId") REFERENCES "fare_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crawler_logs" ADD CONSTRAINT "crawler_logs_adapterId_fkey" FOREIGN KEY ("adapterId") REFERENCES "source_adapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adapter_health_checks" ADD CONSTRAINT "adapter_health_checks_adapterId_fkey" FOREIGN KEY ("adapterId") REFERENCES "source_adapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

