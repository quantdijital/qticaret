import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { AuthBand, AuthShowcase } from "./auth-showcase"
import { BrandMark } from "./brand-mark"

/**
 * The pages before the panel: sign-in, 2FA, a forgotten password, an
 * invitation, a link's confirmation (the owner, 2026-12-11, concept "Canlı
 * vitrin"). From `lg` the form's column beside the brand panel; below it
 * the panel is a short band above the form. The form column comes first
 * in the document, so the keyboard and a screen reader reach it at once
 * (the panel is decoration, hidden from them). The form is at most 360 px
 * wide and its side margins are 20 px, so Turnstile's flexible widget
 * (300 px and up) fits from a 340 px screen. The column is `relative`:
 * Turnstile's slot is measured against the form (`staff-turnstile.tsx`).
 */
export function AuthShell({
  children,
  after,
  wide = false,
}: {
  children: ReactNode
  /** A line under the form (a hint for someone without an account). */
  after?: ReactNode
  /** The 2FA setup's QR code and key need more room than a form. */
  wide?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="grid min-h-svh bg-card text-card-foreground lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      <main className="flex min-w-0 flex-col px-5 pt-[calc(1.25rem_+_var(--sat))] pb-[calc(1.25rem_+_var(--sab))] sm:px-10 sm:py-8 lg:px-12">
        <AuthBand />
        <BrandMark />
        <div
          className={cn(
            "mx-auto mt-8 mb-auto flex w-full flex-col pb-10 sm:my-auto sm:py-10",
            wide ? "max-w-lg" : "max-w-90"
          )}
        >
          <div
            data-auth-box=""
            className="relative flex flex-col [&_[data-slot=button].w-full]:h-10 [&_[data-slot=input]]:h-10"
          >
            {children}
          </div>
          {after ? (
            <div className="mt-6 text-center text-[13px] text-muted-foreground">{after}</div>
          ) : null}
        </div>
        <footer className="text-[12.5px] text-muted-foreground">
          © {new Date().getFullYear()} {t("app.product")}
        </footer>
      </main>
      <AuthShowcase />
    </div>
  )
}

/** The form's title and, only where it says something the title does not, one short line. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  useDocumentTitle(title)
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
      {subtitle ? <p className="text-[14.5px] text-muted-foreground">{subtitle}</p> : null}
    </div>
  )
}
