import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { artistMayPayOnline, parseArtistPaymentMode } from '@/lib/artist-payment-mode'
import prisma from '@/lib/prisma'
import { performanceDirection } from '@/lib/performance-direct-pay'
import { expireDirectPayPerformances } from '@/lib/performance-direct-pay.server'
import { publicName } from '@/lib/public-name'
import { isFlagOn } from '@/lib/feature-flags'
import { artistPayOnlineDecision, isArtistPaidOnline } from '@/lib/artist-online-pay'
import { getPayeeConnections } from '@/lib/artist-online-pay.server'
import { loadCarryRows } from '@/lib/buyin-carry.server'
import { carryChain } from '@/lib/buyin-carry'

/**
 * D3 - the caller's direct-payment performances, both sides:
 *   asArtist:    their own slots (PAID: they are paid; BUY_IN: they pay)
 *   asOrganiser: slots on their events (PAID: they pay; BUY_IN: they are paid)
 * Each row carries `payer`/`payee` and the payee block (name, UPI ID, QR,
 * amount). Optional `?eventId=` narrows the organiser side to one lineup.
 * Expired waiting steps are expired lazily first.
 */
export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const eventId = new URL(req.url).searchParams.get('eventId') || undefined
    const [artist, organiser] = await Promise.all([
      prisma.artist.findUnique({ where: { userId }, select: { id: true } }),
      prisma.organiser.findUnique({ where: { userId }, select: { id: true } }),
    ])
    if (!artist && !organiser) return NextResponse.json({ asArtist: [], asOrganiser: [] })

    const artistWhere = artist ? { artistId: artist.id } : null
    const organiserWhere = organiser ? { event: { organiserId: organiser.id, ...(eventId && { id: eventId }) } } : null
    await expireDirectPayPerformances({ OR: [artistWhere, organiserWhere].filter((x) => x !== null) })

    const include = {
      artist: { select: { upiId: true, upiQrUrl: true, user: { select: { name: true, displayName: true } } } },
      event: { select: { id: true, title: true, date: true, startTime: true, status: true, autoCancelledAt: true, organiserId: true, artistPaymentMode: true, organiser: { select: { orgName: true, upiId: true, upiQrUrl: true } } } },
    } as const
    const base = { paymentMethod: 'DIRECT' as const, directPayStatus: { not: null } }
    const [mine, theirs, atVenueRows] = await Promise.all([
      artistWhere ? prisma.performance.findMany({ where: { ...base, ...artistWhere }, include, orderBy: { createdAt: 'desc' }, take: 50 }) : [],
      organiserWhere ? prisma.performance.findMany({ where: { ...base, ...organiserWhere }, include, orderBy: { createdAt: 'desc' }, take: 100 }) : [],
      // B5 - "At the venue" Buy-ins: confirmed on approval, paid at the venue.
      artistWhere
        ? prisma.performance.findMany({
            where: { ...artistWhere, compensationType: 'BUY_IN', paymentMethod: 'AT_ENTRY', cancelledAt: null, event: { date: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } },
            select: { id: true, buyInAmount: true, event: { select: { id: true, title: true, date: true, organiser: { select: { orgName: true } } } } },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : [],
    ])

    // R4 / GEN-2612-025 - "Pay online ₹X" only with FLAG_RAZORPAY_CONNECT ON
    // and the PAYEE connected (one query for all). Flag OFF -> payOnline null
    // and paidOnline false on every item: cards render as before.
    const flagOn = isFlagOn('RAZORPAY_CONNECT')
    const all = [...mine, ...theirs]
    const conns = flagOn
      ? await getPayeeConnections(all.map((p) => p.event.organiserId), all.map((p) => p.artistId))
      : { organisers: new Map(), artists: new Map() }
    // B8 - rows that use an earlier row's online buy-in (same artist + show):
    // what they carry and when it was first paid ("Buy-in ₹99, paid 23 Dec").
    const carried = new Map<string, { paise: number; paidAt: Date | null }>()
    for (const p of all.filter((r) => r.buyInCarriedFromId)) {
      if (carried.has(p.id)) continue
      const rows = await loadCarryRows(prisma, p.artistId, p.eventId)
      const behind = carryChain(rows, p.id).slice(1).filter((r) => r.onlinePaymentId && !r.onlineRefundStatus)
      const paidAt = behind.map((r) => r.onlinePaidAt).filter(Boolean).map((d) => new Date(d as Date)).sort((x, y) => +x - +y)[0] ?? null
      carried.set(p.id, { paise: behind.reduce((n, r) => n + (r.onlineAmountPaise ?? 0), 0), paidAt })
    }
    const payOnlineFor = (p: (typeof mine)[number], viewer: 'ARTIST' | 'ORGANISER') => {
      if (!flagOn) return null
      const dir = performanceDirection(p)
      if (!dir || dir.payer !== viewer) return null
      // B5 - "At the venue" Buy-in: never an online button.
      if (dir.payer === 'ARTIST' && !artistMayPayOnline(p.event.artistPaymentMode)) return null
      const connection = (dir.payee === 'ORGANISER' ? conns.organisers.get(p.event.organiserId) : conns.artists.get(p.artistId)) ?? null
      const d = artistPayOnlineDecision({ flagOn, row: { ...p, eventStatus: p.event.status, carriedPaise: carried.get(p.id)?.paise ?? 0 }, payeeConnection: connection, actor: viewer })
      return d.ok ? { amountPaise: d.amountPaise, kind: d.kind } : null
    }
    const shape = (p: (typeof mine)[number], viewer: 'ARTIST' | 'ORGANISER') => {
      const dir = performanceDirection(p)
      const artistName = publicName(p.artist.user, 'Artist')
      const payeeIsArtist = dir?.payee === 'ARTIST'
      return {
        id: p.id,
        compensationType: p.compensationType,
        amount: dir?.amount ?? 0,
        // B8 - carried online credit (paise) and when it was paid; due = amount - carried.
        carriedPaise: carried.get(p.id)?.paise ?? 0,
        carriedPaidAt: carried.get(p.id)?.paidAt ?? null,
        dueAmount: Math.max(0, (dir?.amount ?? 0) - (carried.get(p.id)?.paise ?? 0) / 100),
        payer: dir?.payer ?? null,
        payee: dir?.payee ?? null,
        directPayStatus: p.directPayStatus,
        payerReference: p.payerReference,
        paidMarkedAt: p.paidMarkedAt,
        expiresAt: p.expiresAt,
        cancelledAt: p.cancelledAt,
        confirmedAt: p.confirmedAt,
        directRefundStatus: p.directRefundStatus,
        cancelledBy: p.cancelledBy,
        refundReceivedAt: p.refundReceivedAt,
        payOnline: payOnlineFor(p, viewer),
        paidOnline: isArtistPaidOnline(p),
        onlineRefundStatus: p.onlineRefundStatus,
        artistPaymentMode: p.compensationType === 'BUY_IN' ? parseArtistPaymentMode(p.event.artistPaymentMode) : null,
        event: { id: p.event.id, title: p.event.title, date: p.event.date, startTime: p.event.startTime, status: p.event.status, autoCancelledAt: p.event.autoCancelledAt },
        artistName,
        orgName: p.event.organiser.orgName,
        payeeBlock: {
          name: payeeIsArtist ? artistName : p.event.organiser.orgName,
          upiId: payeeIsArtist ? p.artist.upiId : p.event.organiser.upiId,
          upiQrUrl: payeeIsArtist ? p.artist.upiQrUrl : p.event.organiser.upiQrUrl,
        },
      }
    }
    const atVenue = atVenueRows.map((p) => ({ id: p.id, amount: p.buyInAmount ?? 0, event: { id: p.event.id, title: p.event.title, date: p.event.date }, orgName: p.event.organiser.orgName }))
    return NextResponse.json({ asArtist: mine.map((p) => shape(p, 'ARTIST')), asOrganiser: theirs.map((p) => shape(p, 'ORGANISER')), atVenue })
  } catch (err) {
    console.error('Error listing direct-pay performances:', err)
    return NextResponse.json({ error: 'Failed to load payments' }, { status: 500 })
  }
}
