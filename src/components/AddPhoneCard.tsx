'use client'

import { useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import Button from '@/components/ui/Button'
import { ErrorBanner } from '@/components/ErrorBanner'
import { useLocale } from '@/lib/i18n/translate'
import { isOfflineFailure } from '@/lib/network-error'
import { FILL_SOLID_TINT } from '@/lib/statusStyle'

// BUG-2612-018 part A (20 Dec) - the one place a signed-in user adds (or
// changes) their mobile number: +91 10-digit input (same rule as the
// register form) -> Send code -> code -> Verify. Talks to
// /api/users/me/phone/{request,verify}; the number is only saved once the
// code is right. Refreshes the session (needsPhoneVerification) with
// update(), then calls onVerified. Used by /verify-phone (no number on
// file) and the welcome sequence's phone step. Never rendered while SMS
// OTP is off - its callers already skip/redirect then, and the endpoints
// 404 anyway.
//
// BUG-2612-018 B - mode="save" is the SMS-OTP-OFF variant (Profile Mobile
// row, partner apply step): number -> Save, via POST /api/users/me/phone,
// saved UNVERIFIED. Callers pick the mode from /api/auth/sms-otp.

const labelStyle = { fontSize: 'var(--afa-text-ui)', fontWeight: 500, color: 'var(--afa-text-primary)', opacity: 0.7, display: 'block', marginBottom: 'var(--afa-space-6px)' }

const codeInputStyle = {
  width: '100%',
  padding: 'var(--afa-space-14px) var(--afa-space-4)',
  borderRadius: 'var(--afa-radius-md)',
  border: '1px solid var(--afa-border-resting)',
  fontSize: 'var(--afa-text-lead)',
  letterSpacing: '0.3em',
  textAlign: 'center' as const,
  color: 'var(--afa-text-primary)',
  background: 'var(--afa-surface-raised)',
  boxSizing: 'border-box' as const,
}

export default function AddPhoneCard({
  onVerified,
  onSkip,
  skipLabel,
  mode = 'otp',
}: {
  onVerified: (phone: string) => void
  /** When given, a "Not now" link is shown (welcome sequence). */
  onSkip?: () => void
  /** Label for the onSkip link (default "Not now"). */
  skipLabel?: string
  /** 'otp' = code to the number (SMS OTP on); 'save' = save it unverified (SMS OTP off). */
  mode?: 'otp' | 'save'
}) {
  const { update } = useSession()
  const { t: tr } = useLocale()
  const [digits, setDigits] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [devOtp, setDevOtp] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)

  const codeMessages: Record<string, string> = {
    PHONE_IN_USE: tr.addPhone.phoneInUse,
    TOO_MANY_REQUESTS: tr.addPhone.tooManyRequests,
    INVALID_PHONE: tr.addPhone.invalidNumber,
  }

  const post = async (path: string, body: Record<string, string>, fallback: string) => {
    if (isOfflineFailure(null)) {
      setError(tr.loginPage.offlineCodeError)
      return null
    }
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const c = typeof data.code === 'string' ? data.code : ''
        setError(codeMessages[c] || data.error || fallback)
        return null
      }
      return data as { phone?: string; devOtp?: string }
    } catch (err) {
      setError(isOfflineFailure(err) ? tr.loginPage.offlineCodeError : fallback)
      return null
    } finally {
      setSubmitting(false)
    }
  }

  const sendCode = async (phoneDigits: string) => {
    if (submitting) return
    if (!/^\d{10}$/.test(phoneDigits)) {
      setError(tr.addPhone.invalidNumber)
      return
    }
    const data = await post('/api/users/me/phone/request', { phone: `+91${phoneDigits}` }, tr.addPhone.couldNotSend)
    if (!data) return
    setSentTo(data.phone ?? `+91${phoneDigits}`)
    setDevOtp(data.devOtp ?? null)
    setCode('')
  }

  const saveNumber = async (phoneDigits: string) => {
    if (submitting) return
    if (!/^\d{10}$/.test(phoneDigits)) {
      setError(tr.addPhone.invalidNumber)
      return
    }
    const data = await post('/api/users/me/phone', { phone: `+91${phoneDigits}` }, tr.addPhone.couldNotSend)
    if (!data) return
    await update()
    onVerified(data.phone ?? `+91${phoneDigits}`)
  }
  const submitNumber = (phoneDigits: string) => (mode === 'save' ? saveNumber(phoneDigits) : sendCode(phoneDigits))

  // Same as /verify-phone (BUG-2609-063): read the field on submit, since
  // SMS autofill may not fire onChange.
  const verify = async () => {
    if (!sentTo || submitting) return
    const entered = (codeRef.current?.value ?? code).trim()
    setCode(entered)
    if (entered.length !== 6) {
      setError(tr.authCommon.enterSixDigitCode)
      codeRef.current?.focus()
      return
    }
    const data = await post('/api/users/me/phone/verify', { phone: sentTo, code: entered }, tr.registerPage.invalidCodeFallback)
    if (!data) return
    await update()
    onVerified(data.phone ?? sentTo)
  }

  return (
    <div data-testid="add-phone-card" data-mode={mode}>
      {error && (
        <ErrorBanner style={{ marginBottom: 'var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)' }}>{error}</ErrorBanner>
      )}
      {devOtp && (
        <div data-testid="add-phone-dev-otp" style={{ background: FILL_SOLID_TINT, border: '1px solid var(--afa-fill-solid)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-3) var(--afa-space-4)', marginBottom: 'var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
          QA Mode — dev OTP: <strong>{devOtp}</strong> (never shown in production)
        </div>
      )}

      {!sentTo ? (
        <>
          <label htmlFor="add-phone-number" style={labelStyle}>{tr.addPhone.mobileNumberLabel}</label>
          <div style={{ display: 'flex', alignItems: 'stretch', border: '1.5px solid var(--afa-tint-12)', borderRadius: 'var(--afa-radius-md)', overflow: 'hidden', marginBottom: 'var(--afa-space-4)' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '0 var(--afa-space-14px)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.7, borderRight: '1px solid var(--afa-tint-12)' }}>
              +91
            </div>
            <input
              id="add-phone-number"
              name="phoneNumber"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              placeholder={tr.addPhone.tenDigitPlaceholder}
              value={digits}
              onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
              onKeyDown={(e) => e.key === 'Enter' && submitNumber(digits)}
              style={{ flex: 1, minWidth: 0, padding: 'var(--afa-space-3) var(--afa-space-14px)', border: 'none', background: 'transparent', color: 'var(--afa-text-primary)', fontSize: 'var(--afa-text-body)', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
          <Button
            variant="form-submit"
            onClick={() => submitNumber(digits)}
            disabled={submitting}
            style={{ opacity: submitting ? 0.6 : 1 }}
          >
            {mode === 'save'
              ? submitting ? tr.addPhone.savingEllipsis : tr.addPhone.saveNumberButton
              : submitting ? tr.loginPage.sendingEllipsis : tr.addPhone.sendCodeButton}
          </Button>
        </>
      ) : (
        <>
          <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-4)' }}>
            {tr.addPhone.codeSentToTemplate.replace('{phone}', sentTo)}
          </p>
          <input
            ref={codeRef}
            aria-label={tr.verifyPhonePage.sixDigitCodePlaceholder}
            autoComplete="one-time-code"
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={6}
            placeholder={tr.verifyPhonePage.sixDigitCodePlaceholder}
            onKeyDown={(e) => e.key === 'Enter' && verify()}
            style={{ ...codeInputStyle, marginBottom: 'var(--afa-space-4)' }}
          />
          <Button
            variant="form-submit"
            onClick={verify}
            disabled={submitting}
            style={{ opacity: submitting ? 0.6 : 1, marginBottom: 'var(--afa-space-10px)' }}
          >
            {submitting ? tr.loginPage.verifyingEllipsis : tr.registerPage.verifyButton}
          </Button>
          <div style={{ display: 'flex', gap: 'var(--afa-space-4)', flexWrap: 'wrap' }}>
            <Button variant="link" onClick={() => sendCode(sentTo.slice(3))} disabled={submitting}>
              {tr.loginPage.resendCodeButton}
            </Button>
            <Button variant="link" onClick={() => { setSentTo(null); setDevOtp(null); setError('') }} disabled={submitting}>
              {tr.addPhone.changeNumberButton}
            </Button>
          </div>
        </>
      )}

      {onSkip && (
        <div style={{ marginTop: 'var(--afa-space-4)' }}>
          <Button variant="link" onClick={onSkip} disabled={submitting}>
            {skipLabel ?? tr.addPhone.notNowButton}
          </Button>
        </div>
      )}
    </div>
  )
}
