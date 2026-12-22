'use client'

// R4 / GEN-2612-025 (Hitesh, 22 Dec 2026) - artist "Connect Razorpay" on
// the artist's settings page, under a "Payments" sub-heading. Reads
// /api/razorpay/oauth/status?as=artist; renders nothing while
// FLAG_RAZORPAY_CONNECT is OFF ({ enabled: false }), so the page is
// unchanged. Connected -> organisers see "Pay artist online ₹X" on approved
// paid slots, paid into the artist's own Razorpay account.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import RazorpayConnectCard, { type RazorpayConnection } from '@/components/dashboard/RazorpayConnectCard'
import { useToast } from '@/components/Toast'
import { useLocale } from '@/lib/i18n/translate'

export default function ArtistRazorpayConnect() {
  const { t } = useLocale()
  const o = t.organiserDashboard.payouts
  const s = t.performanceDirectPay
  const router = useRouter()
  const { showToast } = useToast()
  const [connection, setConnection] = useState<RazorpayConnection | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/razorpay/oauth/status?as=artist', { cache: 'no-store' })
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
    router.replace('/dashboard/artist/edit')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!connection) return null
  return (
    <section data-afa-artist-rzp-connect aria-label={s.paymentsHeading}>
      <h2 style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 600, marginBottom: 'var(--afa-space-3)', color: 'var(--afa-text-primary)' }}>
        {s.paymentsHeading}
      </h2>
      <RazorpayConnectCard role="artist" connection={connection} onChange={setConnection} />
    </section>
  )
}
