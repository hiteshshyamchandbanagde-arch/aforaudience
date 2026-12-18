'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { useLocale } from '@/lib/i18n/translate';
import { useOtpVerification } from '@/lib/useOtpVerification';
import { subscribeAndSave } from '@/lib/push-subscribe';
import { isOnboardingSequenceDue } from '@/lib/onboarding';
import { BellIcon } from '@/components/icons/VenueIcons';
import BrandWordmark from '@/components/brand/BrandWordmark';
import NewLogoMark from '@/components/brand/NewLogoMark';
import { useNewLogo } from '@/components/brand/NewLogoProvider';
import { splitBrandHeading } from '@/lib/brand-heading';
import { shouldAskWelcomeRole, welcomeFinalCta, isPartnerRole, type WelcomeChoice } from '@/lib/welcome-role';

/**
 * GEN-2609-042 - one-time, full-screen welcome sequence shown after
 * signup: Welcome -> Verify phone -> Enable notifications -> next-step
 * card. Replaces phone verification's old spot in NudgeStack's
 * persistent-banner treatment (PhoneVerifyNudge itself stays - it's the
 * fallback for pre-existing users who never go through this sequence,
 * see docs/onboarding-guidelines.md).
 *
 * Gated on session.user.onboardedAt === null (see lib/onboarding.ts,
 * shared with NudgeStack's own suppression check). Never a hard block -
 * every step that has a real action to decline (verify, enable) has a
 * visible skip path, per the browse-first/never-block principle
 * (docs/design.md §2) - only the sequence's *entry point* (mounting at
 * all) isn't optional, same as any other one-time first-run screen.
 *
 * Reuses .afa-backdrop-mount/.afa-sheet-mount (docs/motion-guidelines.md)
 * for the takeover's entrance - same structure MobileEventFilterSheet.tsx
 * uses, just full-viewport instead of a bottom sheet. Mounts once per
 * sequence (not per internal step change) so the animation only plays
 * on first appearance, not on every Screen 1->2->3->4 transition.
 */

type Step = 1 | 2 | 3 | 4;

export default function WelcomeSequence() {
  const { data: session, status, update } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const { t: tr } = useLocale();
  const otp = useOtpVerification();
  // The mark's row (and its gap) only exists when the new logo is ON, so the
  // OFF render is exactly as before (BUG-2612-002: the empty wrapper's
  // margin made the All-set card 12px taller, run 49407186865).
  const newLogo = useNewLogo();

  const [step, setStep] = useState<Step>(1);
  const [otpCode, setOtpCode] = useState('');
  const [pushSupported, setPushSupported] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // GEN-2612-004 - "What brings you here?" pick, only offered when the
  // sign-up link carried no ?role= (intendedRole null). None by default.
  const [chosenRole, setChosenRole] = useState<WelcomeChoice | null>(null);

  const user = session?.user as
    | { phone?: string | null; isVerified?: boolean; needsPhoneVerification?: boolean; onboardedAt?: string | null; intendedRole?: string | null }
    | undefined;

  useEffect(() => {
    const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setPushSupported(ok);
    if (ok) setPushPermission(Notification.permission);
  }, []);

  // Screen 2 entry: only sends a real code when there's an actual
  // unverified phone to verify - registration's own OTP stage already
  // verifies most users before they ever reach here (see
  // docs/onboarding-guidelines.md), and Google sign-up never collects a
  // phone at all, so those two cases get a brief acknowledgment instead
  // of a form with nothing to submit (handled in the render below).
  // SIGNUP_VERIFY's 5-minute TTL (src/lib/otp.ts) means any code sent
  // back at registration time is long expired by a delayed first login,
  // so a fresh send here is always issued - never assumed still good.
  useEffect(() => {
    if (step !== 2 || !user) return;
    if (user.needsPhoneVerification === true && user.phone) {
      otp.sendCode(user.phone, tr.loginPage.couldNotSendCodeError, tr.authErrors as Record<string, string>, tr.loginPage.offlineCodeError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, user?.needsPhoneVerification, user?.phone]);

  // Screen 3 entry: skip if push isn't supported on this browser, or
  // permission is already decided one way or the other - same gating
  // NotificationOptIn.tsx uses, nothing left to ask.
  useEffect(() => {
    if (step !== 3) return;
    if (!pushSupported || pushPermission !== 'default') setStep(4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, pushSupported, pushPermission]);

  if (status !== 'authenticated' || !user) return null;
  if (!isOnboardingSequenceDue(user.onboardedAt, pathname)) return null;

  const completeOnboarding = async () => {
    setFinishing(true);
    try {
      await fetch('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // A partner pick is saved on the same field ?role= sign-ups store
        // at registration, so later screens (and update()) see it.
        body: JSON.stringify(
          askRole && isPartnerRole(chosenRole)
            ? { onboardingComplete: true, intendedRole: chosenRole }
            : { onboardingComplete: true }
        ),
      });
      await update();
    } finally {
      setFinishing(false);
    }
  };

  const handleVerify = async () => {
    if (!user.phone) return;
    const ok = await otp.verifyCode(user.phone, (session?.user as any).id, otpCode, tr.registerPage.invalidCodeFallback);
    if (ok) setStep(3);
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPushPermission(perm);
      if (perm === 'granted') await subscribeAndSave();
    } catch {
      // Same "don't fail the flow over it" posture as NotificationOptIn -
      // a rejected/failed subscribe just means this step didn't do
      // anything, not an error state to surface.
    } finally {
      setPushBusy(false);
      setStep(4);
    }
  };

  const askRole = shouldAskWelcomeRole(user.intendedRole);
  const cta = welcomeFinalCta(user.intendedRole, askRole ? chosenRole : null);
  const finalCta =
    cta.kind === 'role'
      ? {
          href: cta.href,
          label: tr.welcomeSequence.step4RoleCtaTemplate.replace(
            '{role}',
            cta.role === 'artist' ? tr.roles.ARTIST : cta.role === 'organiser' ? tr.roles.ORGANISER : tr.roles.VENUE_OWNER
          ),
        }
      : { href: cta.href, label: tr.welcomeSequence.step4FallbackCta };
  const roleOptions: { value: WelcomeChoice; label: string }[] = [
    { value: 'audience', label: tr.welcomeSequence.roleOptionAudience },
    { value: 'artist', label: tr.welcomeSequence.roleOptionArtist },
    { value: 'organiser', label: tr.welcomeSequence.roleOptionOrganiser },
    { value: 'venue', label: tr.welcomeSequence.roleOptionVenue },
  ];
  const step1Parts = splitBrandHeading(tr.welcomeSequence.step1Heading);

  return (
    <div
      className="afa-backdrop-mount"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        background: 'var(--afa-surface-page)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflowY: 'auto',
        padding: 'var(--afa-space-6)',
      }}
    >
      <div
        className="afa-sheet-mount"
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--afa-surface-raised)',
          borderRadius: 'var(--afa-radius-xl)',
          border: '1px solid var(--afa-tint-08)',
          padding: 'var(--afa-space-40px)',
          textAlign: 'center',
        }}
      >
        {step === 1 && (
          <>
            {/* BUG-2612-002 - brand on the welcome card: the logo mark
                (follows the new-logo switch; renders nothing when OFF) and
                the red-A wordmark in place of the brand name. */}
            {newLogo && (
              <div style={{ fontSize: 'var(--afa-text-page-title)', marginBottom: 'var(--afa-space-3)' }}>
                <NewLogoMark spot="welcome" />
              </div>
            )}
            <h1 data-testid="welcome-step1-heading" style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-3)' }}>
              {step1Parts ? <>{step1Parts[0]}<BrandWordmark />{step1Parts[1]}</> : tr.welcomeSequence.step1Heading}
            </h1>
            <p style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-secondary)', lineHeight: 1.5, marginBottom: 'var(--afa-space-28px)' }}>
              {tr.welcomeSequence.step1Subtitle}
            </p>
            {/* Run C item 3 - an already-verified phone (sign-up verifies
                it) skips the Verify phone step entirely. SMS OTP toggle:
                so does everyone while SMS OTP is off (needsPhoneVerification
                is false then). */}
            <Button variant="primary" onClick={() => setStep(user.needsPhoneVerification === true ? 2 : 3)}>
              {tr.welcomeSequence.getStartedButton}
            </Button>
          </>
        )}

        {step === 2 && (
          <>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
              {tr.welcomeSequence.step2Heading}
            </h1>
            {user.isVerified ? (
              <>
                <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6)' }}>
                  {tr.verifyPhonePage.alreadyVerifiedMessage}
                </p>
                <Button variant="primary" onClick={() => setStep(3)}>
                  {tr.verifyPhonePage.continueArrow}
                </Button>
              </>
            ) : !user.phone ? (
              <>
                <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6)' }}>
                  {tr.welcomeSequence.noPhoneOnFileMessage}
                </p>
                <Button variant="primary" onClick={() => setStep(3)}>
                  {tr.verifyPhonePage.continueArrow}
                </Button>
              </>
            ) : (
              <>
                <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6)' }}>
                  {tr.welcomeSequence.step2Intro}
                </p>
                {otp.error && <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-4)' }}>{otp.error}</p>}
                {otp.devOtp && (
                  <div style={{ background: 'var(--afa-amber-wash)', border: '1px solid var(--afa-amber)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-10px) var(--afa-space-14px)', marginBottom: 'var(--afa-space-4)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                    QA Mode — dev OTP: <strong>{otp.devOtp}</strong>
                  </div>
                )}
                <input
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  maxLength={6}
                  placeholder={tr.verifyPhonePage.sixDigitCodePlaceholder}
                  onKeyDown={(e) => e.key === 'Enter' && handleVerify()}
                  style={{
                    width: '100%',
                    padding: 'var(--afa-space-3) var(--afa-space-4)',
                    borderRadius: 'var(--afa-radius-md)',
                    border: '1px solid var(--afa-border-resting)',
                    fontSize: 'var(--afa-text-lead)',
                    letterSpacing: '0.3em',
                    textAlign: 'center',
                    color: 'var(--afa-text-primary)',
                    background: 'var(--afa-surface-page)',
                    marginBottom: 'var(--afa-space-4)',
                  }}
                />
                <Button variant="primary" onClick={handleVerify} disabled={otp.submitting || otpCode.length !== 6}>
                  {otp.submitting ? tr.loginPage.verifyingEllipsis : tr.registerPage.verifyButton}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => user.phone && otp.sendCode(user.phone, tr.loginPage.couldNotSendCodeError, tr.authErrors as Record<string, string>, tr.loginPage.offlineCodeError)}
                  disabled={otp.submitting}
                >
                  {tr.loginPage.resendCodeButton}
                </Button>
                <Button variant="secondary" onClick={() => setStep(3)}>
                  {tr.welcomeSequence.skipButton}
                </Button>
              </>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 'var(--afa-space-4)' }}>
              <BellIcon style={{ width: 32, height: 32, color: 'var(--afa-text-primary)' }} />
            </div>
            <p style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-secondary)', lineHeight: 1.5, marginBottom: 'var(--afa-space-6)' }}>
              {tr.notificationOptIn.message}
            </p>
            <Button variant="primary" onClick={handleEnablePush} disabled={pushBusy}>
              {pushBusy ? tr.notificationOptIn.enabling : tr.notificationOptIn.enable}
            </Button>
            <Button variant="secondary" onClick={() => setStep(4)}>
              {tr.welcomeSequence.skipButton}
            </Button>
          </>
        )}

        {step === 4 && (
          <>
            {newLogo && (
              <div style={{ fontSize: 'var(--afa-text-heading)', marginBottom: 'var(--afa-space-3)' }}>
                <NewLogoMark spot="welcome-done" />
              </div>
            )}
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6)' }}>
              {tr.welcomeSequence.step4Heading}
            </h1>
            {askRole && (
              <div
                role="radiogroup"
                aria-labelledby="welcome-role-question"
                data-testid="welcome-role-question"
                style={{ textAlign: 'left', marginBottom: 'var(--afa-space-6)' }}
              >
                <p
                  id="welcome-role-question"
                  style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 600, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-3)', textAlign: 'center' }}
                >
                  {tr.welcomeSequence.roleQuestionHeading}
                </p>
                <div style={{ display: 'grid', gap: 'var(--afa-space-2)' }}>
                  {roleOptions.map((opt) => {
                    const selected = chosenRole === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`welcome-role-${opt.value}`}
                        onClick={() => setChosenRole(opt.value)}
                        style={{
                          minHeight: 44,
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--afa-space-3)',
                          padding: 'var(--afa-space-10px) var(--afa-space-14px)',
                          borderRadius: 'var(--afa-radius-lg)',
                          border: `1px solid ${selected ? 'var(--afa-fill-solid)' : 'var(--afa-border-resting)'}`,
                          background: selected ? 'var(--afa-tint-06)' : 'var(--afa-tint-04)',
                          color: 'var(--afa-text-primary)',
                          fontSize: 'var(--afa-text-body)',
                          fontWeight: selected ? 600 : 500,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 16,
                            height: 16,
                            flexShrink: 0,
                            borderRadius: '50%',
                            border: `2px solid ${selected ? 'var(--afa-fill-solid)' : 'var(--afa-border-resting)'}`,
                            background: selected ? 'var(--afa-fill-solid)' : 'transparent',
                            boxShadow: selected ? 'inset 0 0 0 2px var(--afa-surface-raised)' : 'none',
                          }}
                        />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Button
              variant="primary"
              data-testid="welcome-final-cta"
              disabled={finishing}
              onClick={async () => {
                await completeOnboarding();
                router.push(finalCta.href);
              }}
            >
              {finalCta.label}
            </Button>
            <Button variant="secondary" onClick={completeOnboarding} disabled={finishing}>
              {tr.welcomeSequence.skipButton}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
