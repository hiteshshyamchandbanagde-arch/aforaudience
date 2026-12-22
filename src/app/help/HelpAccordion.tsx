"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { parseFaqInline, sectionForHash, type FaqBlock, type FaqSection } from "@/lib/faq-content"

// GEN-2612-009 - one accordion row per question. A deep link (#alerts,
// #login, ... or a question id) opens every question of that section, or
// just the linked question, and scrolls to it.

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseFaqInline(text).map((run, i) =>
        run.kind === "bold" ? (
          <strong key={i}>{run.text}</strong>
        ) : run.kind === "link" ? (
          <Link key={i} href={run.href} style={{ color: "var(--afa-fill-solid)", fontWeight: 600 }}>
            {run.text}
          </Link>
        ) : (
          <span key={i}>{run.text}</span>
        ),
      )}
    </>
  )
}

function Blocks({ blocks }: { blocks: FaqBlock[] }) {
  return (
    <>
      {blocks.map((b, i) =>
        typeof b === "string" ? (
          <p key={i} style={{ margin: "0 0 var(--afa-space-3)" }}>
            <Inline text={b} />
          </p>
        ) : (
          <ol key={i} style={{ margin: "0 0 var(--afa-space-3)", paddingLeft: "var(--afa-space-5)" }}>
            {b.steps.map((s, j) => (
              <li key={j} style={{ marginBottom: "var(--afa-space-1)" }}>
                <Inline text={s} />
              </li>
            ))}
          </ol>
        ),
      )}
    </>
  )
}

export default function HelpAccordion({ sections }: { sections: FaqSection[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set())

  useEffect(() => {
    function fromHash() {
      const hash = window.location.hash
      const sec = sectionForHash(hash)
      if (!sec) return
      const id = hash.replace(/^#/, "").toLowerCase()
      const section = sections.find((s) => s.id === sec)
      const ids = id === sec ? (section?.items.map((it) => it.id) ?? []) : [id]
      setOpen((prev) => new Set([...prev, ...ids]))
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }))
    }
    fromHash()
    window.addEventListener("hashchange", fromHash)
    return () => window.removeEventListener("hashchange", fromHash)
  }, [sections])

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--afa-space-40px)", color: "var(--afa-text-primary)" }}>
      {sections.map((sec) => (
        <section key={sec.id} id={sec.id} data-testid={`faq-section-${sec.id}`} style={{ scrollMarginTop: "var(--afa-space-80px)" }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-heading)", fontWeight: 700, marginBottom: "var(--afa-space-4)" }}>
            {sec.title}
          </h2>
          {sec.body && (
            <div style={{ fontSize: "var(--afa-text-body)", lineHeight: 1.6 }}>
              <Blocks blocks={sec.body} />
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", borderTop: sec.items.length ? "1px solid var(--afa-tint-12)" : undefined }}>
            {sec.items.map((it) => {
              const isOpen = open.has(it.id)
              return (
                <div key={it.id} id={it.id} style={{ borderBottom: "1px solid var(--afa-tint-12)", scrollMarginTop: "var(--afa-space-80px)" }}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`${it.id}-answer`}
                    onClick={() => toggle(it.id)}
                    style={{
                      width: "100%",
                      minHeight: "var(--afa-space-48px)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "var(--afa-space-3)",
                      padding: "var(--afa-space-3) 0",
                      background: "none",
                      border: "none",
                      color: "var(--afa-text-primary)",
                      fontFamily: "var(--font-sans)",
                      fontSize: "var(--afa-text-title)",
                      fontWeight: 600,
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <span>{it.q}</span>
                    <span aria-hidden="true" style={{ color: "var(--afa-text-muted)" }}>{isOpen ? "−" : "+"}</span>
                  </button>
                  <div
                    id={`${it.id}-answer`}
                    role="region"
                    hidden={!isOpen}
                    style={{ fontSize: "var(--afa-text-body)", lineHeight: 1.6, color: "var(--afa-text-secondary)", paddingBottom: "var(--afa-space-2)" }}
                  >
                    <Blocks blocks={it.a} />
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
