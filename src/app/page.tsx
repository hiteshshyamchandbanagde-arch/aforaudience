import HomePageClient from "./HomePageClient"
import { getLiveCitiesSafe } from "@/lib/live-cities.server"
import { isFlagOn } from "@/lib/feature-flags"

// Events copy A (Hitesh, 14 Oct) - the hero tag counts the cities with an
// upcoming APPROVED show. Read here on the server, cached for 5 minutes
// (live-cities.server.ts), so there is no client fetch for it. The page
// itself is regenerated on the same 5-minute clock (ISR); without this the
// count would stay at whatever the build saw.
export const revalidate = 300

export default async function Home() {
  const liveCities = await getLiveCitiesSafe()
  // GEN-2612-009 - footer "Help & FAQ" only while FLAG_FAQ is on.
  return <HomePageClient liveCities={liveCities} faqOn={isFlagOn("FAQ")} />
}
