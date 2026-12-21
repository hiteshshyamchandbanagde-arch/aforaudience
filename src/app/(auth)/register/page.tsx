import { Suspense } from "react"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import RegisterForm from "./RegisterForm"
import SignupsSoon from "./SignupsSoon"
import BrandLoader from "@/components/BrandLoader"
import AuthLayout from "@/components/AuthLayout"
import { signupsClosedForViewer } from "@/lib/launch-waves.server"

// S1b-b1 - while launch wave W1 is closed, non-admins get "New sign-ups
// open soon" instead of the form (the register API refuses anyway).
export default async function RegisterPage() {
  // BUG-2612-045 - a signed-in visitor never gets the sign-up form (it
  // rendered with a SIGN OUT header off a stale session): they go home.
  // Signed out, the page and its header render logged out.
  const session = await getServerSession(authOptions)
  if (session?.user) redirect("/")
  const closed = await signupsClosedForViewer()
  return (
    <AuthLayout compact>
      {closed ? (
        <SignupsSoon />
      ) : (
        <Suspense fallback={<BrandLoader />}>
          <RegisterForm />
        </Suspense>
      )}
    </AuthLayout>
  )
}
