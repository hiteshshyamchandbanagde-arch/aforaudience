// GEN-2609-042 - extracted from NotificationOptIn.tsx so the onboarding
// welcome sequence's notification-opt-in screen can reuse the exact same
// VAPID subscribe + persist logic instead of forking it. No behavior
// change from the original inline version.

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export async function subscribeAndSave() {
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapidKey) {
    console.warn('[push] NEXT_PUBLIC_VAPID_PUBLIC_KEY not set');
    return;
  }

  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  // Permission being 'granted' does NOT guarantee a subscription object
  // exists on this device - e.g. if permission was granted at some point
  // before the VAPID public key was available client-side, subscribe()
  // was never actually called. Create one now if that's the case; since
  // permission is already decided, this won't show any prompt.
  const sub =
    existing ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    }));

  await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
}

// BUG-2612-048 - sign-out on a shared phone: drop this device's row on the
// server (by endpoint) while the session still exists, so the next account
// signed in here doesn't inherit pushes and the old one stops getting them
// on a phone it left. The browser subscription itself is kept - the next
// sign-in re-links it (relinkPushSubscription) without a permission prompt.
// Never throws and never waits more than 3s: sign-out must always happen.
export async function releasePushSubscription(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const reg = await Promise.race([
      navigator.serviceWorker.getRegistration(),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), 3000)),
    ]);
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
  } catch {
    // Offline or no push support: nothing to release / sign out anyway.
  }
}

// BUG-2612-048 - on sign-in and on every signed-in app load, move this
// device's endpoint to whoever is signed in now (the server upserts by
// endpoint and reassigns userId). Only when permission is already granted,
// so this never prompts.
export async function relinkPushSubscription(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  await subscribeAndSave();
}
