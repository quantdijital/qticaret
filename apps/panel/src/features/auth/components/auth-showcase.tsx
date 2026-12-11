import { ShoppingBag } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatMoney, formatPercent } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { DeltaBadge } from "@qticaret/admin-ui/patterns/delta-badge"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Card } from "@qticaret/admin-ui/ui/card"
import "./auth-showcase.css"

// The sales line's shape: a day that climbs (decorative, no data behind it)
const LINE = "M0 44 C20 40 30 46 50 38 S80 30 100 34 S130 20 150 24 S185 12 205 16 S240 6 260 4"

/** The panel's colour mesh, dot grid and grain. */
function Backdrop() {
  return (
    <>
      <div className="qt-auth-mesh" />
      <div className="qt-auth-dots" />
      <div className="qt-auth-grain" />
    </>
  )
}

/** Three of the panel's own cards, as a shop sees them on a good day. */
function Cards() {
  const { t } = useTranslation()
  const S = "login.showcase"
  return (
    <div className="relative h-[360px] w-[420px] max-w-full">
      <Card className="absolute top-0 left-0 w-[300px] gap-0 px-5 py-4 shadow-overlay">
        <div className="flex items-center justify-between">
          <span className="text-[13px] text-muted-foreground">{t(`${S}.sales`)}</span>
          <DeltaBadge current={24860} previous={21000} />
        </div>
        <p className="mt-1.5 text-3xl font-semibold tracking-tight tabular">
          {formatMoney(24860, "try")}
        </p>
        <svg viewBox="0 0 260 56" className="mt-2 block h-14 w-full" preserveAspectRatio="none">
          <path d={`${LINE} L260 56 L0 56Z`} className="fill-chart-1/15" />
          <path d={LINE} className="fill-none stroke-chart-1" strokeWidth="2" />
        </svg>
        <p className="mt-1.5 flex gap-4 text-xs text-muted-foreground tabular">
          <span>{t(`${S}.orders`, { count: 38 })}</span>
          <span>{t(`${S}.conversion`, { value: formatPercent(0.032) })}</span>
        </p>
      </Card>
      <Card className="absolute top-[196px] -right-[30px] w-[290px] flex-row items-center gap-3 px-4 py-3.5 shadow-overlay">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <ShoppingBag className="size-4.5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13.5px] font-semibold">
            {t(`${S}.newOrder`)}{" "}
            <span className="font-normal text-muted-foreground tabular">#1048</span>
          </span>
          <span className="truncate text-[12.5px] text-muted-foreground">
            {t(`${S}.orderLine`, { name: "Ayşe Yılmaz", count: 2 })}
          </span>
        </span>
        <span className="text-[13.5px] font-semibold tabular">{formatMoney(1240, "try")}</span>
      </Card>
      <Card className="absolute top-[300px] -left-[10px] w-[290px] flex-row items-center gap-2.5 px-3.5 py-3 shadow-overlay">
        <StatusBadge tone="info">{t(`${S}.shipped`)}</StatusBadge>
        <span className="truncate text-[12.5px] text-muted-foreground">
          {t(`${S}.shippedLine`, { carrier: "Aras", count: 3 })}
        </span>
      </Card>
    </div>
  )
}

/**
 * The brand side of the sign-in pages (the owner, 2026-12-11, concept
 * "Canlı vitrin"): from `lg` a rounded panel beside the form with the
 * panel's own cards floating on the shop's colours; below it a short band
 * above the form. Decoration only: hidden from screen readers, nothing to
 * focus, its figures illustrative.
 */
export function AuthShowcase({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <aside
      aria-hidden="true"
      className={cn("qt-auth-panel m-3 hidden rounded-2xl lg:block", className)}
    >
      <Backdrop />
      <div className="absolute inset-0 flex items-center justify-center p-12 pb-32">
        <Cards />
      </div>
      <p className="absolute right-11 bottom-10 left-11 max-w-md text-[22px] leading-tight font-semibold tracking-tight">
        {t("login.showcase.line")}
        <br />
        <span className="qt-auth-copy-muted">{t("login.showcase.lineMuted")}</span>
      </p>
    </aside>
  )
}

/** The phone's and tablet's band above the form: the colours and one short line. */
export function AuthBand() {
  const { t } = useTranslation()
  return (
    <div
      aria-hidden="true"
      className="qt-auth-panel qt-auth-band relative -mx-5 -mt-[calc(1.25rem_+_var(--sat))] mb-7 h-[calc(7.5rem_+_var(--sat))] sm:-mx-10 sm:-mt-8 lg:hidden"
    >
      <Backdrop />
      <p className="absolute bottom-4 left-5 text-[13px] sm:left-10">{t("login.showcase.short")}</p>
    </div>
  )
}
