import { notFound, redirect } from "next/navigation"
import { isFlagOn } from "@/lib/feature-flags"

// GEN-2612-009 - /faq is an alias of /help (404 too while FLAG_FAQ is off).
export const dynamic = "force-dynamic"

export default function FaqAlias() {
  if (!isFlagOn("FAQ")) notFound()
  redirect("/help/")
}
