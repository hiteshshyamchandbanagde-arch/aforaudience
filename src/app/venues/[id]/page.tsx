import prisma from '@/lib/prisma'
import { buildDirectionsUrl } from '@/lib/maps-url'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { venueRateAccess, venueRateSummary, type RateViewer } from '@/lib/venue-rates'
import VenueDetailClient, { VenueDetailData } from './VenueDetailClient'

// See src/app/venues/page.tsx for why this is needed.
export const dynamic = 'force-dynamic'

interface SeatSection {
  id: string
  name: string
  seats: number
  price: number
}

async function getVenue(id: string) {
  try {
    return await prisma.venue.findUnique({
      where: { id },
      include: { owner: { select: { userId: true } }, dayRates: { select: { hourlyRate: true, dailyRate: true } } },
    })
  } catch (err) {
    console.error('Failed to fetch venue:', err)
    return null
  }
}

// GEN-2612-010 - who is looking, for the rental-rate gate. Any failure reads
// as logged out (the safe side: no rates).
async function getRateViewer(): Promise<RateViewer> {
  try {
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return null
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, organiser: { select: { isApproved: true } } },
    })
    if (!user) return null
    return { userId: user.id, role: user.role, organiserApproved: user.organiser ? user.organiser.isApproved : null }
  } catch (err) {
    console.error('Failed to read venue page viewer:', err)
    return null
  }
}

export default async function VenuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [venue, viewer] = await Promise.all([getVenue(id), getRateViewer()])

  if (!venue || !venue.isApproved) {
    return <VenueDetailClient venue={null} />
  }

  const sections = (venue.seatMap as { sections?: SeatSection[] } | null)?.sections || []

  // Plain, JSON-serializable subset only - keeps the server/client prop
  // boundary clean (no raw Prisma Date fields etc. crossing it).
  //
  // GEN-2608-074 - photos and acousticRating are both real columns on
  // Venue that were never threaded through to the client at all (found
  // during the redesign audit, not previously tracked as their own
  // ticket): the detail page rendered zero photos and always showed
  // "Not Rated Yet" regardless of whether a real rating existed.
  const venueData: VenueDetailData = {
    id: venue.id,
    name: venue.name,
    address: venue.address,
    city: venue.city,
    state: venue.state,
    capacity: venue.capacity,
    facilities: venue.facilities,
    sections,
    directionsUrl: buildDirectionsUrl(venue),
    photos: venue.photos,
    acousticRating: venue.acousticRating,
    // GEN-2612-010 - the rate summary is only computed (and only crosses
    // to the client) for approved organisers, the owner and admins.
    rateAccess: venueRateAccess(viewer, { ownerUserId: venue.owner?.userId ?? null }),
    rate: null,
    signedIn: viewer !== null,
    canRequest: viewer?.organiserApproved === true,
  }
  if (venueData.rateAccess === 'rates') {
    venueData.rate = venueRateSummary({
      rateType: venue.rateType,
      hourlyRate: venue.hourlyRate,
      dailyRate: venue.dailyRate,
      dayRates: venue.dayRates,
    })
  }

  return <VenueDetailClient venue={venueData} />
}
