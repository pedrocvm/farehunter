/**
 * alerter.ts
 *
 * After each scan cycle, checks whether any newly-found fares match active
 * PriceTargets and triggers Telegram notifications.
 *
 * The alerter only fires for fares with:
 *   - price <= PriceTarget.maxPrice
 *   - status not EXPIRED/POSSIBLE_ERROR
 *   - confidenceScore >= MIN_CONFIDENCE (avoids alerting on stale cache)
 *   - alertLevel STRONG, EXCELLENT, or RARE
 */

import { prisma } from '@farehunter/db'
import { logger } from '@farehunter/core'

const MIN_CONFIDENCE   = 55    // minimum confidence score to trigger an alert
const MIN_OPPORTUNITY  = 60    // minimum opportunity score to trigger an alert
const ALERT_COOLDOWN_H = 6     // don't re-alert the same user for the same route within N hours

export interface AlertResult {
  triggered:  number
  skipped:    number
}

/**
 * Check all active PriceTargets against recently-found fares.
 * Creates NotificationEvent records and (if Telegram is configured) sends messages.
 */
export async function checkAndAlert(): Promise<AlertResult> {
  let triggered = 0
  let skipped   = 0

  // Load active targets with user telegram connections
  const targets = await prisma.priceTarget.findMany({
    where: { isActive: true },
    include: {
      user: {
        include: { telegram: true },
      },
    },
  }).catch(() => [])

  for (const target of targets) {
    // Find fares that beat the target price for this route
    const fares = await prisma.fareResult.findMany({
      where: {
        route: {
          originCode:      target.originCode,
          destinationCode: target.destinationCode,
        },
        price: { lte: target.maxPrice },
        // Only alert on fares we trust: VERIFIED (confirmed at source) or
        // CANDIDATE that hasn't been verified yet but isn't dead.
        // STALE/EXPIRED/INCONSISTENT must NEVER trigger alerts — they're
        // either out of date or known to be wrong.
        status: { in: ['VERIFIED', 'CANDIDATE'] },
        confidenceScore: { gte: MIN_CONFIDENCE },
        opportunityScore: { gte: MIN_OPPORTUNITY },
        alertLevel: { in: ['STRONG', 'EXCELLENT', 'RARE'] },
        // Only fares found in the last 2 scan cycles
        fetchedAt: { gte: new Date(Date.now() - 2 * 4 * 3_600_000) },
      },
      include: { route: true, airline: true },
      orderBy: { price: 'asc' },
      take: 3,
    }).catch(() => [])

    if (fares.length === 0) { skipped++; continue }

    // Check cooldown: did we already alert this user for this route recently?
    const cooldownCutoff = new Date(Date.now() - ALERT_COOLDOWN_H * 3_600_000)
    const recentAlert = await prisma.notificationEvent.findFirst({
      where: {
        userId: target.userId,
        createdAt: { gte: cooldownCutoff },
        fare: {
          route: {
            originCode:      target.originCode,
            destinationCode: target.destinationCode,
          },
        },
      },
    }).catch(() => null)

    if (recentAlert) { skipped++; continue }

    // Take the best fare and alert
    const bestFare = fares[0]!

    logger.info(
      {
        userId:      target.userId,
        route:       `${target.originCode}→${target.destinationCode}`,
        price:       bestFare.price,
        maxPrice:    target.maxPrice,
        alertLevel:  bestFare.alertLevel,
        fareId:      bestFare.id,
      },
      'alerter: triggering alert',
    )

    // Create a NotificationEvent record (used for history + dedup)
    await prisma.notificationEvent.create({
      data: {
        userId:   target.userId,
        fareId:   bestFare.id,
        status:   'PENDING',
        channel:  'TELEGRAM',
        message:  buildAlertMessage(bestFare, target),
      },
    }).catch((err) => logger.warn({ err }, 'alerter: failed to create notification event'))

    // Send via Telegram if credentials are available
    const telegram = target.user.telegram
    if (telegram?.chatId && process.env['TELEGRAM_BOT_TOKEN']) {
      await sendTelegramMessage(
        telegram.chatId,
        buildAlertMessage(bestFare, target),
        bestFare.id,
      )
    }

    // Update PriceTarget.triggeredAt
    await prisma.priceTarget.update({
      where: { id: target.id },
      data: { triggeredAt: new Date() },
    }).catch(() => undefined)

    triggered++
  }

  return { triggered, skipped }
}

// ─── Message builder ──────────────────────────────────────────────────────────

function buildAlertMessage(
  fare:   { price: unknown; currency: string; departureAt: Date; returnAt: Date | null; stops: number; alertLevel: string; deeplink: string | null; airline: { name: string }; route: { originCode: string; destinationCode: string } },
  target: { maxPrice: unknown },
): string {
  const price   = Number(fare.price)
  const max     = Number(target.maxPrice)
  const savings = Math.round(((max - price) / max) * 100)
  const dep     = new Date(fare.departureAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const ret     = fare.returnAt ? new Date(fare.returnAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : null
  const emoji   = fare.alertLevel === 'EXCELLENT' ? '🔥' : fare.alertLevel === 'RARE' ? '⭐' : '✈️'
  const direct  = fare.stops === 0 ? 'direto' : `${fare.stops} escala`

  let msg = `${emoji} *FareHunter — Oferta encontrada!*\n\n`
  msg += `*${fare.route.originCode} → ${fare.route.destinationCode}*\n`
  msg += `*${fare.currency} ${price.toFixed(2)}* _(${savings}% abaixo da sua meta)_\n\n`
  msg += `✈️ ${fare.airline.name} · ${direct}\n`
  msg += `📅 Ida: ${dep}`
  if (ret) msg += `  ·  Volta: ${ret}`
  msg += '\n\n'
  if (fare.deeplink) {
    msg += `[Ver oferta →](${fare.deeplink})\n`
  }
  msg += `\n_Preço encontrado agora. Confirme disponibilidade antes de comprar._`
  return msg
}

// ─── Telegram sender ──────────────────────────────────────────────────────────

async function sendTelegramMessage(
  chatId:  string,
  text:    string,
  fareId:  string,
): Promise<void> {
  const token = process.env['TELEGRAM_BOT_TOKEN']
  if (!token) return

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        chat_id:    chatId,
        text,
        parse_mode: 'Markdown',
        disable_web_page_preview: false,
      }),
      signal: AbortSignal.timeout(10_000),
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      logger.warn({ chatId, status: res.status, body }, 'alerter: Telegram send failed')

      // Update notification event status
      await prisma.notificationEvent.updateMany({
        where: { fareId, status: 'PENDING' },
        data:  { status: 'FAILED' },
      }).catch(() => undefined)

      return
    }

    await prisma.notificationEvent.updateMany({
      where: { fareId, status: 'PENDING' },
      data:  { status: 'SENT', sentAt: new Date() },
    }).catch(() => undefined)

    logger.info({ chatId, fareId }, 'alerter: Telegram message sent')
  } catch (err) {
    logger.warn({ err, chatId, fareId }, 'alerter: Telegram send error')
  }
}
