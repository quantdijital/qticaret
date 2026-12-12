import { Link, useRouterState } from "@tanstack/react-router"
import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@qticaret/admin-ui/ui/breadcrumb"
import { usePageTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { trailFor } from "./trail"
import type { TrailStep } from "./trail"

/** The top bar's trail; gone when the bar is narrow (the page's own heading says it). */
export function TopbarTrail() {
  const { t } = useTranslation()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const title = usePageTitle()
  const steps = trailFor(pathname, title, (key) => t(key))
  if (steps.length === 0) {
    return null
  }
  const label = (step: TrailStep) => (step.words ? step.label : t(step.label))
  // Narrow, the page alone; then the steps above it; the group last, when there is room
  const shown = (index: number) =>
    steps[index]?.group
      ? "hidden @4xl/topbar:inline-flex"
      : index < steps.length - 1
        ? "hidden @2xl/topbar:inline-flex"
        : ""
  return (
    <Breadcrumb aria-label={t("topbar.trail")} className="hidden min-w-0 @md/topbar:block">
      <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-1.5">
        {steps.map((step, index) => (
          <Fragment key={`${step.label}-${String(index)}`}>
            {index > 0 ? (
              <BreadcrumbSeparator className={`text-muted-foreground/60 ${shown(index - 1)}`} />
            ) : null}
            <BreadcrumbItem className={`min-w-0 ${shown(index)}`}>
              {index === steps.length - 1 ? (
                <BreadcrumbPage className="truncate font-medium">{label(step)}</BreadcrumbPage>
              ) : step.to ? (
                <BreadcrumbLink asChild className="truncate">
                  <Link to={step.to}>{label(step)}</Link>
                </BreadcrumbLink>
              ) : (
                <span className="truncate">{label(step)}</span>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
