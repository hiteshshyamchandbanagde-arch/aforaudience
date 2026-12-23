// B8 (23 Dec 2026) - DB side of "a buy-in already paid counts when the
// artist comes back to the same show". Pure rules + self-tests:
// src/lib/buyin-carry.ts (scripts/buyin-carry.test.ts).
import prisma from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { carryChain, carryCredit, type CarryCredit, type CarryRow } from '@/lib/buyin-carry'

type Db = Pick<typeof prisma, 'performance'> | Prisma.TransactionClient

export const carryRowSelect = {
  id: true, createdAt: true, cancelledAt: true, cancelledBy: true, compensationType: true,
  onlinePaymentId: true, onlineAmountPaise: true, onlinePaidAt: true, onlineRefundStatus: true,
  onlineRefundOwedPaise: true, buyInCarriedFromId: true,
} as const

/** Every lineup row of this artist for this event (the carry rules' input). */
export function loadCarryRows(db: Db, artistId: string, eventId: string): Promise<CarryRow[]> {
  return db.performance.findMany({ where: { artistId, eventId }, select: carryRowSelect })
}

/** Rule 1 - the credit this artist brings back to this event, or null. */
export async function findCarryCredit(db: Db, artistId: string, eventId: string): Promise<CarryCredit | null> {
  return carryCredit(await loadCarryRows(db, artistId, eventId))
}

/** Money (paise) a row carries from earlier rows, still held (0 when none). */
export async function carriedPaiseFor(db: Db, row: { id: string; artistId: string; eventId: string; buyInCarriedFromId?: string | null }): Promise<number> {
  if (!row.buyInCarriedFromId) return 0
  const rows = await loadCarryRows(db, row.artistId, row.eventId)
  return carryChain(rows, row.id).slice(1).reduce(
    (n, r) => n + (r.onlinePaymentId && !r.onlineRefundStatus && !(r.onlineRefundOwedPaise && r.onlineRefundOwedPaise > 0) ? r.onlineAmountPaise ?? 0 : 0),
    0,
  )
}

/** A unique-index clash on buyInCarriedFromId: the credit was just used by another approval. */
export function isCarryClash(err: unknown): boolean {
  const e = err as { code?: string; meta?: { target?: unknown } }
  return e?.code === 'P2002' && JSON.stringify(e.meta?.target ?? '').includes('buyInCarriedFromId')
}
