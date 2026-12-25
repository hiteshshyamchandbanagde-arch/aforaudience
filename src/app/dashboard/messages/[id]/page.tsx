'use client'

import { useSession } from 'next-auth/react'
import { useRouter, useParams } from 'next/navigation'
import { useEffect, useState, useCallback, useRef } from 'react'
import SiteNav from '@/components/SiteNav'
import BrandLoader from '@/components/BrandLoader'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/Toast'
import { useLocale } from '@/lib/i18n/translate'
import { formatDate } from '@/lib/format-date'
import { guardSignIn } from '@/lib/sign-in-guard'

interface Message {
  id: string
  senderId: string
  body: string
  createdAt: string
}

interface ThreadData {
  conversationId: string
  contextType: string
  label: string | null
  isActive: boolean
  participants: { id: string; name: string; displayName: string | null }[]
  messages: Message[]
}

const POLL_MS = 15000

export default function MessageThreadPage() {
  const { t: tr, locale } = useLocale()
  const { data: session, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const conversationId = params?.id as string
  const { showToast } = useToast()

  const [thread, setThread] = useState<ThreadData | null>(null)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (status === 'unauthenticated') guardSignIn(router)
  }, [status, router])

  const fetchThread = useCallback(async () => {
    try {
      const res = await fetch(`/api/conversations/${conversationId}/messages`)
      if (res.ok) {
        setThread(await res.json())
      } else if (res.status === 403 || res.status === 404) {
        showToast(tr.messageThreadPage.conversationUnavailable, 'error')
        router.push('/dashboard/messages')
      }
    } finally {
      setLoading(false)
    }
    // showToast/router intentionally omitted - stable enough not to
    // need re-subscribing the poll interval on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId])

  useEffect(() => {
    if (status !== 'authenticated' || !conversationId) return
    fetchThread()
    const interval = setInterval(fetchThread, POLL_MS)
    return () => clearInterval(interval)
  }, [status, conversationId, fetchThread])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [thread?.messages.length])

  const handleSend = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    try {
      const res = await fetch(`/api/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: text }),
      })
      if (res.ok) {
        setDraft('')
        await fetchThread()
      } else {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || tr.messageThreadPage.sendFailed, 'error')
      }
    } catch {
      showToast(tr.messageThreadPage.sendFailed, 'error')
    } finally {
      setSending(false)
    }
  }

  if (status === 'loading' || loading || !thread) {
    return (
      <>
        <SiteNav />
        <BrandLoader />
      </>
    )
  }

  const myId = (session?.user as any)?.id as string

  return (
    <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
      <SiteNav />
      <div style={{ maxWidth: '640px', margin: '0 auto', padding: 'var(--afa-space-6) var(--afa-space-4)', display: 'flex', flexDirection: 'column', height: 'calc(100vh - 80px)' }}>
        <div style={{ marginBottom: 'var(--afa-space-3)' }}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subheading)', color: 'var(--afa-text-primary)', margin: 0 }}>
            {thread.label ?? tr.messageThreadPage.fallbackTitle}
          </h1>
          {!thread.isActive && (
            <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.55, marginTop: 'var(--afa-space-1)' }}>
              {tr.messageThreadPage.closedNotice}
            </p>
          )}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)', paddingBottom: 'var(--afa-space-4)' }}>
          {thread.messages.length === 0 && (
            <p style={{ color: 'var(--afa-text-primary)', opacity: 0.5, fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-body)' }}>
              {tr.messageThreadPage.emptyMessages}
            </p>
          )}
          {thread.messages.map((m) => {
            const mine = m.senderId === myId
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '75%',
                  background: mine ? 'var(--afa-sage)' : 'var(--afa-tint-06)',
                  color: mine ? 'var(--afa-white)' : 'var(--afa-text-primary)',
                  borderRadius: 'var(--afa-radius-lg)',
                  padding: 'var(--afa-space-2) var(--afa-space-3)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 'var(--afa-text-body)',
                  wordBreak: 'break-word',
                }}
              >
                {m.body}
                <div style={{ fontSize: 'var(--afa-text-caption)', opacity: 0.6, marginTop: 'var(--afa-space-1)' }}>
                  {formatDate(m.createdAt, 'time', locale)}
                </div>
              </div>
            )
          })}
          <div ref={bottomRef} />
        </div>

        {thread.isActive ? (
          <div style={{ display: 'flex', gap: 'var(--afa-space-2)', paddingTop: 'var(--afa-space-2)', borderTop: '1px solid var(--afa-tint-10)' }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 2000))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSend()
                }
              }}
              placeholder={tr.messageThreadPage.inputPlaceholder}
              style={{
                flex: 1,
                padding: 'var(--afa-space-10px) var(--afa-space-3)',
                borderRadius: 'var(--afa-radius-2xl)',
                border: '1px solid var(--afa-tint-20)',
                fontFamily: 'var(--font-sans)',
                fontSize: 'var(--afa-text-body)',
                background: 'var(--afa-surface-raised)',
                color: 'var(--afa-text-primary)',
              }}
            />
            <Button
              variant="solid"
              size="pill-md"
              fullWidth={false}
              onClick={handleSend}
              disabled={sending || !draft.trim()}
            >
              {tr.messageThreadPage.sendBtn}
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  )
}
