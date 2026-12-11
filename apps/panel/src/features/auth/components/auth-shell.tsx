import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { BrandMark } from "./brand-mark"

/**
 * The pages before the panel: sign-in, a forgotten password, an
 * invitation, 2FA, a link's confirmation (the owner, 2026-12-11: one
 * centred card on a calm background, as a shop owner's sign-in elsewhere).
 * From `sm` up the box is a card on the page's background; on a phone the
 * page is the box, so a 360 px screen still holds Turnstile's 300 px
 * widget beside the side margins. The box is `relative`: Turnstile's
 * hidden slot is measured against it (`staff-turnstile.tsx`).
 */
export function AuthShell({
  children,
  after,
  wide = false,
}: {
  children: ReactNode
  /** A line under the box, outside it (a hint for someone without an account). */
  after?: ReactNode
  /** The 2FA setup's QR code and key need more room than a form. */
  wide?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-svh flex-col bg-card sm:bg-background">
      <main className="flex flex-1 flex-col items-center px-6 pt-[calc(2.5rem_+_var(--sat))] pb-8 sm:px-10 sm:pt-[max(3rem,14svh)] sm:pb-12">
        <div className={cn("flex w-full flex-col gap-5", wide ? "sm:max-w-lg" : "sm:max-w-100")}>
          <div
            data-auth-box=""
            className="relative flex flex-col gap-8 text-card-foreground sm:rounded-xl sm:border sm:bg-card sm:p-8 sm:shadow-card"
          >
            <BrandMark />
            <div className="flex flex-col">{children}</div>
          </div>
          {after ? (
            <div className="text-center text-[13px] text-muted-foreground">{after}</div>
          ) : null}
        </div>
      </main>
      <footer className="px-6 pt-2 pb-[calc(1.25rem_+_var(--sab))] text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} {t("app.product")}
      </footer>
    </div>
  )
}

/** The box's title and, only where it says something the title does not, one short line. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  useDocumentTitle(title)
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
      {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
    </div>
  )
}
