'use client'

// R3 / GEN-2612-024 (Hitesh, 22 Dec 2026) - venue owner "Connect Razorpay"
// on the venue settings page. Reads /api/razorpay/oauth/status?as=venue;
// renders nothing while FLAG_RAZORPAY_CONNECT is OFF ({ enabled: false }),
// so the page is unchanged. Connected -> organisers see "Pay online ₹X" on
// accepted bookings, paid into the owner's own Razorpay account.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import RazorpayConnectCard, { type RazorpayConnection } from '@/components/dashboard/RazorpayConnectCard'
import { useToast } from '@/components/Toast'
import { useLocale } from '@/lib/i18n/translate'

export default function VenueRazorpayConnect() {
  const { t } = useLocale()
  const o = t.organiserDashboard.payouts
  const router = useRouter()
  const { showToast } = useToast()
  const [connection, setConnection] = useState<RazorpayConnection | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/razorpay/oauth/status?as=venue', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (alive && c?.enabled) setConnection({ status: c.status, accountId: c.accountId, mode: c.mode })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // Back from Razorpay: ?razorpay=connected|denied|failed -> one toast, then drop the param.
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get('razorpay')
    if (!outcome) return
    if (outcome === 'connected') showToast(o.rzpConnectedToast, 'success')
    else if (outcome === 'denied') showToast(o.rzpDeniedToast, 'error')
    else showToast(o.rzpFailedToast, 'error')
    router.replace('/dashboard/venue/edit')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!connection) return null
  return (
    <div data-afa-venue-rzp-connect>
      <RazorpayConnectCard role="venue" connection={connection} onChange={setConnection} />
    </div>
  )
}
