import { Outlet, useRouterState } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ReportExportButton } from "@/features/reports/components/report-export"
import { ReportRangePicker } from "@/features/reports/components/report-range-picker"
import { useReport } from "@/features/reports/use-report"
import { formatCount } from "@qticaret/admin-ui/lib/format"

const REPORT_TABS = [
  { to: "/reports", key: "summary" },
  { to: "/reports/products", key: "products" },
  { to: "/reports/categories", key: "categories" },
  { to: "/reports/brands", key: "brands" },
  { to: "/reports/customers", key: "customers" },
  { to: "/reports/marketing", key: "marketing" },
  { to: "/reports/daily", key: "daily" },
  { to: "/reports/finance", key: "finance" },
  { to: "/reports/stock", key: "stock" },
  { to: "/reports/search", key: "search" },
] as const

/**
 * Reports (docs/06 §4, F11.1–F11.4): a preset period or a range of days,
 * each report a page of its own under Raporlar in the menu (summary, products, categories, brands, customers,
 * promotions and traffic sources, day by day, finance, stock); every
 * table as one Excel file, or a table as CSV, made on the server. The
 * range stays in the address. No personal data but the
 * customers tab's top spenders (a recorded read).
 */
export function ReportsLayout() {
  const { t } = useTranslation()
  const report = useReport()
  // The finance and stock tabs' files are their own reports; every other tab's, the sales report
  const kind = useRouterState({
    select: (state) =>
      state.location.pathname.endsWith("/reports/finance")
        ? ("finance" as const)
        : state.location.pathname.endsWith("/reports/stock")
          ? ("stock" as const)
          : state.location.pathname.endsWith("/reports/search")
            ? ("search" as const)
            : state.location.pathname.endsWith("/reports/customers")
              ? ("customers" as const)
              : ("sales" as const),
  })
  const tabs = REPORT_TABS.map((tab) => ({ to: tab.to, label: t(`reports.tabs.${tab.key}`) }))
  const path = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, "") })
  // The open tab's name before the page's in the browser tab ("Ürünler · Raporlar")
  const open = tabs.find((tab) => tab.to === path)
  useDocumentTitle(open ? `${open.label} · ${t("nav.reports")}` : undefined)
  // A phone with the app shell: the period is the screen's width under the title, not in the
  // top bar, where it ran off the screen and dragged the page wider (2026-12-12)
  const mobile = useIsMobile()
  const bar = useMobileBar()
  const phone = mobile && bar.host
  const file =
    // Searches have no file: their lists are the page; customers' is the list's export
    kind === "search" || kind === "customers" ? null : (
      <ReportExportButton report={kind} format="xlsx" />
    )
  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
      <PageHeader
        // The open report names the page; the kinds are under Raporlar in the menu (the owner, 2026-12-11)
        title={open && open.to !== "/reports" ? open.label : t("nav.reports")}
        description={t("reports.description")}
        action={
          phone ? (
            file
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <ReportRangePicker />
              {file}
            </div>
          )
        }
      />
      {phone ? <ReportRangePicker phone /> : null}
      <Outlet />
      {report.data?.capped ? (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.capped", { count: formatCount(50_000) })}
        </p>
      ) : null}
    </div>
  )
}
