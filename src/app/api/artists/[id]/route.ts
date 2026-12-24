import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { PUBLIC_LINEUP_WHERE } from '@/lib/public-lineup'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params

    const artist = await prisma.artist.findUnique({
      where: { id },
      // D3 - an artist's UPI is only shown to the payer, never on public reads.
      omit: { upiId: true, upiQrUrl: true },
      include: {
        user: { select: { name: true, displayName: true, avatar: true } },
        performances: {
          where: PUBLIC_LINEUP_WHERE,
          include: { event: { include: { venue: true } } },
        },
        _count: { select: { performances: { where: PUBLIC_LINEUP_WHERE } } },
      },
    })

    if (!artist) {
      return NextResponse.json({ error: 'Artist not found' }, { status: 404 })
    }

    return NextResponse.json(artist)
  } catch (err) {
    console.error('Error fetching artist:', err)
    return NextResponse.json({ error: 'Failed to fetch artist' }, { status: 500 })
  }
}
