/**
 * POST /api/scan/trigger
 *
 * Starts a background scanner cycle if data is stale (last fare fetched
 * more than SCAN_STALENESS_MINUTES ago). Returns immediately — the scan
 * runs as a detached child process so the response is not blocked.
 *
 * Response 200:
 *   { status: 'started'  }  — scan spawned
 *   { status: 'fresh'    }  — data is recent, no scan needed
 *   { status: 'running'  }  — a scan is already in progress (lock file exists)
 *
 * Response 500:
 *   { error: 'failed to spawn scanner' }
 *
 * Security: this endpoint is intentionally unauthenticated for ease of
 * development. Add auth before exposing to production traffic.
 */

import { NextResponse } from 'next/server'
import { spawn }        from 'child_process'
import { existsSync, writeFileSync, unlinkSync, readFileSync } from 'fs'
import { resolve }      from 'path'
import { prisma }       from '@farehunter/db'

// ─── Config ───────────────────────────────────────────────────────────────────

/** Minimum age (minutes) before a new scan is triggered */
const SCAN_STALENESS_MINUTES = 15

/** Lock file path — presence means a scan is currently running */
const LOCK_FILE = resolve(process.cwd(), '.scan.lock')

/** Root of the monorepo (two levels up from apps/web) */
const MONOREPO_ROOT = resolve(process.cwd(), '../..')

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isLockStale(): boolean {
  if (!existsSync(LOCK_FILE)) return false
  try {
    const ts = parseInt(readFileSync(LOCK_FILE, 'utf8').trim(), 10)
    // Lock is stale if older than 20 minutes (scanner should never run that long)
    return Date.now() - ts > 20 * 60 * 1_000
  } catch {
    return true
  }
}

function acquireLock(): void {
  writeFileSync(LOCK_FILE, String(Date.now()), 'utf8')
}

function releaseLock(): void {
  try { unlinkSync(LOCK_FILE) } catch { /* ignore */ }
}

// ─── Handler ─────────────────────────────────────────────────────────────────

export async function POST() {
  // 1. Check lock — is a scan already running?
  if (existsSync(LOCK_FILE) && !isLockStale()) {
    return NextResponse.json({ status: 'running' })
  }

  // 2. Check staleness — is data fresh enough?
  try {
    const latest = await prisma.fareResult.findFirst({
      orderBy: { fetchedAt: 'desc' },
      select:  { fetchedAt: true },
    })

    if (latest?.fetchedAt) {
      const ageMs = Date.now() - new Date(latest.fetchedAt).getTime()
      if (ageMs < SCAN_STALENESS_MINUTES * 60_000) {
        return NextResponse.json({ status: 'fresh', ageMinutes: Math.floor(ageMs / 60_000) })
      }
    }
  } catch {
    // DB error — still allow scan to proceed
  }

  // 3. Acquire lock and spawn scanner detached
  try {
    acquireLock()

    const child = spawn(
      'pnpm',
      ['--filter', '@farehunter/scanner', 'start'],
      {
        cwd:      MONOREPO_ROOT,
        detached: true,
        stdio:    'ignore',
        env: {
          ...process.env,
          SCANNER_RUN_ONCE:      'true',
          SCANNER_MONTHS_AHEAD:  '6',
          SCANNER_CONCURRENCY:   '5',
        },
      },
    )

    // Release lock when scanner process exits
    child.on('exit', () => releaseLock())
    child.on('error', () => releaseLock())
    child.unref()

    return NextResponse.json({ status: 'started' })
  } catch (err) {
    releaseLock()
    console.error('[POST /api/scan/trigger] failed to spawn scanner', err)
    return NextResponse.json({ error: 'failed to spawn scanner' }, { status: 500 })
  }
}
