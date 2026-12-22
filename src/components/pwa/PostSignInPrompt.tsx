'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Button from '@/components/ui/Button';
import { useModalSheet } from '@/lib/use-modal-sheet';
import { subscribeAndSave } from '@/lib/push-subscribe';
import { FAQ_LINKS } from '@/lib/faq-content';
import {
  PROMPT_DISMISS_KEY,
  detectPlatform,
  parseDismissedAt,
  promptStep,
  type PromptPermission,
  type PromptStep,
} from '@/lib/install-prompt';

/**
 * GEN-2612-013 (22 Dec 2026) - install + notifications prompt after
 * sign-in, flag INSTALL_PROMPT (rendered by the root layout only while the
 * flag is on; the older Android-only InstallPrompt steps aside then).
 * Which step shows is decided by promptStep() in lib/install-prompt.ts:
 *   iPhone/iPad, not installed -> Add-to-Home-Screen steps ("How?" -> /help#alerts)
 *   Android with beforeinstallprompt -> one-tap Install
 *   installed / desktop, permission undecided -> Allow notifications
 * "Not now" hides it for 7 days (localStorage, try/catch: private mode).
 */

interface BeforeInstallPromptEvent extends Event {
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

function readDismissed(): number | null {
  try {
    return parseDismissedAt(localStorage.getItem(PROMPT_DISMISS_KEY));
  } catch {
    return null;
  }
}

function isInstalled(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function readPermission(): PromptPermission {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported';
  return Notification.permission as PromptPermission;
}

export default function PostSignInPrompt({ faqOn = false }: { faqOn?: boolean }) {
  const { status } = useSession();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [step, setStep] = useState<PromptStep>('none');
  const [tick, setTick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onBefore = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setTick((t) => t + 1);
    };
    window.addEventListener('beforeinstallprompt', onBefore);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBefore);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setStep(
      promptStep({
        signedIn: status === 'authenticated',
        platform: detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0),
        installed: isInstalled(),
        canInstall: deferred !== null,
        permission: readPermission(),
        dismissedAt: readDismissed(),
        now: Date.now(),
      }),
    );
  }, [status, deferred, tick]);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(PROMPT_DISMISS_KEY, String(Date.now()));
    } catch {
      /* private mode: it just shows again next load */
    }
    setStep('none');
  }, []);

  const onInstall = async () => {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === 'dismissed') dismiss();
    } finally {
      setDeferred(null);
      setTick((t) => t + 1);
    }
  };

  const onAllow = async () => {
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') await subscribeAndSave();
    } catch {
      /* unsupported or blocked: nothing more to offer */
    } finally {
      setTick((t) => t + 1);
    }
  };

  const visible = step !== 'none';
  useModalSheet(visible, ref, dismiss, { modal: false });
  if (!visible) return null;

  const title =
    step === 'ios-steps' ? 'Get alerts on your iPhone' : step === 'android-install' ? 'Install AforAudience' : 'Turn on alerts';

  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby="afa-post-signin-title"
      data-testid="post-signin-prompt"
      data-step={step}
      style={{
        position: 'fixed',
        left: 'var(--afa-space-4)',
        right: 'var(--afa-space-4)',
        bottom: 'var(--afa-space-4)',
        zIndex: 50,
        maxWidth: 480,
        margin: '0 auto',
        background: 'var(--afa-surface-raised)',
        color: 'var(--afa-text-primary)',
        border: '1px solid var(--afa-border-resting)',
        borderRadius: 'var(--afa-radius-xl)',
        boxShadow: '0 10px 30px var(--afa-shadow)',
        padding: 'var(--afa-space-4)',
      }}
    >
      <div id="afa-post-signin-title" style={{ fontWeight: 700, fontSize: 'var(--afa-text-body-lg)', marginBottom: 'var(--afa-space-2)' }}>
        {title}
      </div>
      {step === 'ios-steps' ? (
        <ol style={{ margin: '0 0 var(--afa-space-3)', paddingLeft: 'var(--afa-space-5)', fontSize: 'var(--afa-text-ui)', lineHeight: 1.5, color: 'var(--afa-text-secondary)' }}>
          <li>Tap <strong>Share</strong> (square with arrow).</li>
          <li>Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</li>
          <li>Open AforAudience <strong>from the new icon</strong>.</li>
          <li>Tap <strong>Allow</strong> when asked about notifications.</li>
        </ol>
      ) : (
        <p style={{ margin: '0 0 var(--afa-space-3)', fontSize: 'var(--afa-text-ui)', lineHeight: 1.5, color: 'var(--afa-text-secondary)' }}>
          {step === 'android-install'
            ? 'Install the app for quick access and alerts about your shows.'
            : 'Get an alert when your booking, gig or request changes.'}
        </p>
      )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--afa-space-3)', flexWrap: 'wrap' }}>
        {step === 'ios-steps' && faqOn && (
          <a href={FAQ_LINKS.alerts} style={{ marginRight: 'auto', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-fill-solid)', fontWeight: 600 }}>
            How?
          </a>
        )}
        <Button variant="text-link" onClick={dismiss}>
          Not now
        </Button>
        {step === 'android-install' && (
          <Button variant="primary" size="pill-md" fullWidth={false} onClick={onInstall}>
            Install
          </Button>
        )}
        {step === 'notifications' && (
          <Button variant="primary" size="pill-md" fullWidth={false} onClick={onAllow}>
            Allow notifications
          </Button>
        )}
      </div>
    </div>
  );
}
