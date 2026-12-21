'use client'

import SiteNav from '@/components/SiteNav'
import Button from '@/components/ui/Button'
import { useLocale } from '@/lib/i18n/translate'

// BUG-2612-028 - friendly ticket-download error: Retry (the same PDF
// link) + My Tickets (the QR there works at the door).
export default function TicketErrorClient({ bookingId }: { bookingId: string | null }) {
  const { t: tr } = useLocale()
  const safeId = bookingId && /^[A-Za-z0-9_-]+$/.test(bookingId) ? bookingId : null
  return (
    <>
      <SiteNav />
      <main
        data-afa-ticket-error
        style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', color: 'var(--afa-text-primary)', padding: 'var(--afa-space-48px) var(--afa-space-6)', maxWidth: 560, margin: '0 auto', fontFamily: 'var(--font-sans)' }}
      >
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title)', margin: '0 0 var(--afa-space-3)' }}>
          {tr.ticketsPage.ticketErrorTitle}
        </h1>
        <p style={{ fontSize: 'var(--afa-text-body)', lineHeight: 1.6, color: 'var(--afa-text-secondary)', margin: '0 0 var(--afa-space-6)' }}>
          {tr.ticketsPage.ticketErrorBody}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-3)' }}>
          {safeId && (
            <Button variant="primary" href={`/api/bookings/${safeId}/ticket`} data-afa-ticket-retry>
              {tr.ticketsPage.ticketErrorRetry}
            </Button>
          )}
          <Button variant="outline-neutral" href="/tickets/" data-afa-ticket-error-my-tickets>
            {tr.checkoutPage.viewMyTicketsArrow}
          </Button>
        </div>
      </main>
    </>
  )
}
