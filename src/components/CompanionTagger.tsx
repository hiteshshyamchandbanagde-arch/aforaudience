'use client'

import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useLocale } from '@/lib/i18n/translate'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'

// BUG-2612-029 - Companion Tagging (reputation epic §7) used to live
// inline on /checkout/[bookingId] only, which is reached only by online
// payment ("coming soon"), so nobody could tag anyone (QA CompanionTag:
// 0 rows). Moved here unchanged so the same UI, consent flow and APIs
// (GET/PATCH/DELETE /api/bookings/[id]/companions, /api/users/search)
// also serve the You're-going screen and the My Tickets "Tag friends"
// sheet, for pay-at-entry and free bookings too. The server caps tags at
// seats - 1 (maxCompanions).
//
// `onTagsChange` lets a host (My Tickets) refresh its own card.

// Companion Tagging Phase 1 (reputation epic §7) types.
export type CompanionUser = { id: string; name: string; displayName: string | null; avatar: string | null }
export type CompanionTag = { id: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; taggedUser: CompanionUser }

export default function CompanionTagger({ bookingId, onTagsChange }: { bookingId: string | undefined; onTagsChange?: (tags: CompanionTag[]) => void }) {
  const { t: tr } = useLocale()
  const { status: authStatus } = useSession()
  // Companion Tagging Phase 1 - separate from the payment state above
  // since tagging never blocks or is blocked by the payment flow.
  const [companionConsent, setCompanionConsent] = useState(false)
  const [companionTags, setCompanionTags] = useState<CompanionTag[]>([])
  // Feedback cmsaodzsy: cap tags to actual seats on this booking (server
  // is the real enforcement in the API route - this just gives clear
  // in-line UX instead of letting someone search, pick, and then hit an
  // error). Null until the GET response arrives.
  const [companionMax, setCompanionMax] = useState<number | null>(null)
  const [companionQuery, setCompanionQuery] = useState('')
  const [companionResults, setCompanionResults] = useState<CompanionUser[]>([])
  const [companionSearching, setCompanionSearching] = useState(false)
  const [companionBusy, setCompanionBusy] = useState(false)
  const [companionError, setCompanionError] = useState('')
  // FIX-1 (21 Dec): set once the user ticks/unticks consent. The first load
  // below can land after that tick (slow function, desktop renders two
  // copies); it must not put consent back to the server's older value,
  // which unmounted the search box and its results mid-search.
  const consentTouched = useRef(false)

  // Load existing companion tags/consent once the booking is known.
  // Independent of payment state - tagging is available on PENDING
  // bookings too, same as the rest of this page's summary.
  useEffect(() => {
    if (!bookingId || authStatus !== 'authenticated') return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/bookings/${bookingId}/companions`)
        if (!res.ok || cancelled) return
        const data = await res.json()
        if (!consentTouched.current) setCompanionConsent(!!data.companionTaggingConsent)
        setCompanionTags(data.tags || [])
        setCompanionMax(typeof data.maxCompanions === 'number' ? data.maxCompanions : null)
      } catch {
        // Non-critical - checkout still works without this section.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bookingId, authStatus])

  // Debounced companion search - 2 char minimum matches the API's floor.
  useEffect(() => {
    if (companionQuery.trim().length < 2) {
      setCompanionResults([])
      return
    }
    let cancelled = false
    setCompanionSearching(true)
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(companionQuery.trim())}`)
        if (!res.ok || cancelled) return
        const data = await res.json()
        setCompanionResults(data.users || [])
      } catch {
        if (!cancelled) setCompanionResults([])
      } finally {
        if (!cancelled) setCompanionSearching(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [companionQuery])

  const toggleCompanionConsent = async (checked: boolean) => {
    if (!bookingId) return
    setCompanionError('')
    consentTouched.current = true
    setCompanionConsent(checked) // optimistic
    try {
      const res = await fetch(`/api/bookings/${bookingId}/companions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consent: checked }),
      })
      if (!res.ok) throw new Error('Failed to update')
    } catch {
      setCompanionConsent(!checked) // revert
      setCompanionError(tr.checkoutPage.couldNotSaveRetry)
    }
  }

  const addCompanion = async (u: CompanionUser) => {
    if (!bookingId) return
    setCompanionBusy(true)
    setCompanionError('')
    try {
      const res = await fetch(`/api/bookings/${bookingId}/companions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addUserIds: [u.id] }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || tr.checkoutPage.failedToTagFallback)
      setCompanionTags(data.tags || [])
      onTagsChange?.(data.tags || [])
      if (typeof data.maxCompanions === 'number') setCompanionMax(data.maxCompanions)
      setCompanionQuery('')
      setCompanionResults([])
    } catch (err: any) {
      setCompanionError(err.message || tr.checkoutPage.couldNotTagPerson)
    } finally {
      setCompanionBusy(false)
    }
  }

  const removeCompanion = async (tagId: string) => {
    if (!bookingId) return
    setCompanionBusy(true)
    try {
      const res = await fetch(`/api/bookings/${bookingId}/companions?tagId=${tagId}`, { method: 'DELETE' })
      if (res.ok) {
        const next = companionTags.filter((t) => t.id !== tagId)
        setCompanionTags(next)
        onTagsChange?.(next)
      }
    } finally {
      setCompanionBusy(false)
    }
  }

  // B3 C4 - no tagging box on a 1-seat booking (no extra seat to give).
  // Once every extra seat is tagged the search below hides too and only
  // the tagged names (removable) stay. Same rule as showTaggingBox in
  // src/lib/guest-seat.ts (not imported: that module is server-side).
  if (companionMax === 0 && companionTags.length === 0) return null

  // Companion Tagging Phase 1 (reputation epic §7) - optional, never
  // blocks payment. Search is disabled until consent is checked, since
  // the API itself refuses to create tags without it.
  return (
    <div
      data-afa-companion-tagger
      style={{
        background: 'var(--afa-surface-raised)',
        color: 'var(--afa-text-primary)',
        border: '1px solid var(--afa-tint-08)',
        borderRadius: 'var(--afa-radius-lg)',
        padding: 'var(--afa-space-5)',
        marginBottom: 'var(--afa-space-5)',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 'var(--afa-text-body-lg)', marginBottom: 'var(--afa-space-1)' }}>{tr.checkoutPage.tagYourBuddies}</div>
      <p style={{ fontSize: 'var(--afa-text-ui)', opacity: 0.6, marginBottom: 'var(--afa-space-3)' }}>
        {tr.checkoutPage.tagBuddiesIntro}
        {companionMax !== null && (
          <>
            {' '}
            {companionMax === 0
              ? tr.checkoutPage.noExtraSeatToTag
              : tr.checkoutPage.upToCompanionsTemplate
                  .replace('{max}', String(companionMax))
                  .replace('{word}', companionMax === 1 ? tr.checkoutPage.companionSingular : tr.checkoutPage.companionPlural)
                  .replace('{seats}', String(companionMax + 1))}
          </>
        )}
      </p>

      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--afa-space-2)', fontSize: 'var(--afa-text-ui)', opacity: 0.75, marginBottom: 'var(--afa-space-3)', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={companionConsent}
          onChange={(e) => toggleCompanionConsent(e.target.checked)}
          style={{ marginTop: 'var(--afa-space-2px)' }}
        />
        <span>
          {tr.checkoutPage.companionConsentLabel}
        </span>
      </label>

      {companionTags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)', marginBottom: companionConsent ? 'var(--afa-space-3)' : 0 }}>
          {companionTags.map((t) => (
            <span
              key={t.id}
              style={{
                fontSize: 'var(--afa-text-ui)', display: 'flex', alignItems: 'center', gap: 'var(--afa-space-6px)',
                background: 'var(--afa-surface-raised)', color: 'var(--afa-text-primary)', borderRadius: 'var(--afa-radius-pill)', padding: '5px var(--afa-space-6px) 5px var(--afa-space-3)', // token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107)
              }}
            >
              {t.taggedUser.displayName || t.taggedUser.name}
              <span style={{ opacity: 0.5, fontSize: 'var(--afa-text-micro)' }}>
                {t.status === 'PENDING' ? tr.checkoutPage.companionPending : t.status === 'ACCEPTED' ? tr.checkoutPage.companionConfirmed : tr.checkoutPage.companionDeclined}
              </span>
              <Button
                variant="close"
                size={20}
                onClick={() => removeCompanion(t.id)}
                disabled={companionBusy}
                aria-label={tr.checkoutPage.removeAriaLabelTemplate.replace('{name}', t.taggedUser.name)}
                style={{ fontSize: 'var(--afa-text-body)' }}
              >
                ×
              </Button>
            </span>
          ))}
        </div>
      )}

      {companionConsent && (
        companionMax !== null && companionTags.filter((t) => t.status !== 'DECLINED').length >= companionMax ? (
          companionMax > 0 && (
            <p style={{ fontSize: 'var(--afa-text-ui)', opacity: 0.55, fontStyle: 'italic' }}>
              {tr.checkoutPage.maxTaggedNoticeTemplate.replace('{max}', String(companionMax))}
            </p>
          )
        ) : (
        <div style={{ position: 'relative' }}>
          <Input
            type="text"
            value={companionQuery}
            onChange={(e) => setCompanionQuery(e.target.value)}
            placeholder={tr.checkoutPage.searchByNamePlaceholder}
            disabled={companionBusy}
          />
          {companionSearching && (
            <div style={{ fontSize: 'var(--afa-text-small)', opacity: 0.5, marginTop: 'var(--afa-space-6px)' }}>{tr.checkoutPage.searchingEllipsis}</div>
          )}
          {companionResults.length > 0 && (
            <div style={{ marginTop: 'var(--afa-space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)' }}>
              {companionResults
                .filter((u) => !companionTags.some((t) => t.taggedUser.id === u.id))
                .map((u) => (
                  <Button
                    key={u.id}
                    variant="menu-row"
                    onClick={() => addCompanion(u)}
                    disabled={companionBusy}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span>{u.displayName || u.name} <span style={{ opacity: 0.5, fontSize: 'var(--afa-text-small)' }}>@{u.name}</span></span>
                    <span style={{ color: 'var(--afa-fill-solid)', fontWeight: 600, fontSize: 'var(--afa-text-small)' }}>{tr.checkoutPage.tagButtonLabel}</span>
                  </Button>
                ))}
            </div>
          )}
        </div>
        )
      )}

      {companionError && (
        <div style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-error-bright)', marginTop: 'var(--afa-space-2)' }}>{companionError}</div>
      )}
    </div>
  )
}
