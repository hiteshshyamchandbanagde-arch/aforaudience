import crypto from "crypto"
import { prisma } from "@/lib/prisma"
import { toMsg91Mobile } from "@/lib/msg91"
import { isProductionEnv } from "@/lib/env-guard"

const OTP_LENGTH = 6
const OTP_EXPIRY_MINUTES = 5
const MAX_SEND_PER_WINDOW = 3
const SEND_WINDOW_MINUTES = 10
const MAX_VERIFY_ATTEMPTS = 5

// PHONE_ADD (BUG-2612-018): a signed-in user adding/changing their number -
// the code goes to the NEW number (/api/users/me/phone/*).
export type OtpPurpose = "LOGIN" | "SIGNUP_VERIFY" | "PHONE_ADD"

interface OtpProvider {
  name: string
  send(phone: string, code: string): Promise<void>
}

// Never calls a real SMS gateway - the code is returned to the caller (see
// devCode below) so the QA UI can display it directly. Used everywhere
// outside Production (preview, development, local) unless the number is in
// SMS_TEST_ALLOWLIST, and in Production only with an explicit
// OTP_PROVIDER=mock. See resolveOtpProviderName.
class MockOtpProvider implements OtpProvider {
  name = "mock"
  async send(phone: string, code: string): Promise<void> {
    console.log(`[MOCK OTP] phone=${phone} code=${code} (not actually sent - QA only)`)
  }
}

// Production. India-only for now - MSG91's OTP API requires DLT template
// registration per TRAI regulation, which is India-specific.
class Msg91OtpProvider implements OtpProvider {
  name = "msg91"
  async send(phone: string, code: string): Promise<void> {
    const authKey = process.env.MSG91_AUTH_KEY
    const templateId = process.env.MSG91_TEMPLATE_ID
    if (!authKey || !templateId) {
      throw new Error(
        "MSG91_AUTH_KEY / MSG91_TEMPLATE_ID missing - cannot send real OTP. Check Vercel Production env vars."
      )
    }

    const res = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", authkey: authKey },
      body: JSON.stringify({
        template_id: templateId,
        mobile: toMsg91Mobile(phone),
        otp: code,
        otp_expiry: OTP_EXPIRY_MINUTES,
      }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`MSG91 send failed: ${res.status} ${text}`)
    }
  }
}

/** Digits only, Indian numbers as 91XXXXXXXXXX; null if not a valid number. */
function normalisePhoneForAllowlist(phone: string): string | null {
  try {
    return toMsg91Mobile(phone.trim())
  } catch {
    return null
  }
}

function isInSmsTestAllowlist(phone: string): boolean {
  const target = normalisePhoneForAllowlist(phone)
  if (!target) return false
  return (process.env.SMS_TEST_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .some((entry) => normalisePhoneForAllowlist(entry) === target)
}

/**
 * The one place that decides whether an OTP goes out as a real SMS (T6 -
 * tests must never text a real number; on 11 Dec a branch deploy with
 * OTP_PROVIDER unset did exactly that).
 *
 * - Production (VERCEL_ENV=production): fail-safe `OTP_PROVIDER ?? "msg91"`.
 *   A missing env var must never silently fall back to mock; only an
 *   explicit "mock" enables it.
 * - Anywhere else (preview, development, local): always "mock", except when
 *   OTP_PROVIDER=msg91 AND `phone` is listed in SMS_TEST_ALLOWLIST
 *   (comma-separated, e.g. +919890831785; compared normalised). No phone
 *   (the route's LOGIN no-user branch) means mock.
 */
export function resolveOtpProviderName(phone?: string): "msg91" | "mock" {
  const configured = process.env.OTP_PROVIDER
  if (isProductionEnv()) return configured === "mock" ? "mock" : "msg91"
  if (configured === "msg91" && phone && isInSmsTestAllowlist(phone)) return "msg91"
  return "mock"
}

export function getProvider(phone?: string): OtpProvider {
  return resolveOtpProviderName(phone) === "msg91" ? new Msg91OtpProvider() : new MockOtpProvider()
}

function generateNumericCode(length: number): string {
  const max = 10 ** length
  return crypto.randomInt(0, max).toString().padStart(length, "0")
}

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex")
}

export interface GenerateAndSendResult {
  ok: true
  /** Only populated when using the mock provider (never for a real MSG91 send). */
  devCode?: string
}

export async function generateAndSendOtp(phone: string, purpose: OtpPurpose): Promise<GenerateAndSendResult> {
  const windowStart = new Date(Date.now() - SEND_WINDOW_MINUTES * 60_000)
  const recentCount = await prisma.otp.count({
    where: { phone, purpose, createdAt: { gte: windowStart } },
  })
  if (recentCount >= MAX_SEND_PER_WINDOW) {
    throw new Error("Too many OTP requests. Please wait a few minutes and try again.")
  }

  const provider = getProvider(phone)
  const code = generateNumericCode(OTP_LENGTH)
  const codeHash = hashCode(code)
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60_000)

  await prisma.otp.create({ data: { phone, codeHash, purpose, expiresAt } })
  await provider.send(phone, code)

  return { ok: true, devCode: provider.name === "mock" ? code : undefined }
}

export async function verifyOtp(
  phone: string,
  submittedCode: string,
  purpose: OtpPurpose
): Promise<{ ok: boolean; error?: string }> {
  const otp = await prisma.otp.findFirst({
    where: { phone, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  })

  if (!otp) return { ok: false, error: "No pending code for this number. Request a new one." }
  if (otp.expiresAt < new Date()) return { ok: false, error: "Code expired. Request a new one." }
  if (otp.attempts >= MAX_VERIFY_ATTEMPTS) {
    return { ok: false, error: "Too many incorrect attempts. Request a new code." }
  }

  if (hashCode(submittedCode) !== otp.codeHash) {
    await prisma.otp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } })
    return { ok: false, error: "Incorrect code." }
  }

  await prisma.otp.update({ where: { id: otp.id }, data: { consumedAt: new Date() } })
  return { ok: true }
}
