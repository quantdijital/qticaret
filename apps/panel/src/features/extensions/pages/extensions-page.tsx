import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { usePlan } from "@/features/settings/api/plan"
import { matchesSearch } from "../flag-rules"
import { packageName } from "@/features/settings/plan-rules"
import { purchasesAllowed } from "@/lib/connection"
import { AttentionBox, ConnectedServices } from "../components/extension-blocks"
import { ExtensionRow } from "../components/extension-row"
import { extensionLink, packagesLink } from "../links"
import type { ExtensionTab } from "../links"
import { EXTENSION_CATEGORIES } from "../registry"
import type { ExtensionCategory } from "../registry"
import type { ExtensionsSearch } from "../search"
import type { ExtensionView } from "../state"
import { byCategory, countsOf, isRunning } from "../state"
import { useExtensions } from "../use-extensions"
import { useToggle } from "../use-toggle"

type Tab = ExtensionCategory | "all"

/** At most this many connected services as cards; the rest are in their lists. */
const CARDS = 8

/**
 * Eklentiler: every optional capability of the shop, by category, each
 * with where it stands now and the control it needs. A switch turns it
 * here with the same call (and the same question first) as its own
 * page; a row opens that page, "Bağla" its Kurulum tab. What waits
 * for the shop stands on top, with the action that fixes it.
 */
export function ExtensionsPage() {
  const { t } = useTranslation()
  const search: ExtensionsSearch = useSearch({ from: "/_auth/extensions/" })
  const navigate = useNavigate({ from: "/extensions/" })
  const { views, facts, ready } = useExtensions()
  const toggler = useToggle(facts)
  const plan = usePlan()
  const tab: Tab = search.category ?? "all"
  const query = search.q ?? ""

  const go = (next: Partial<ExtensionsSearch>) => {
    void navigate({ search: (was) => ({ ...was, ...next }), replace: true })
  }
  // An entry opens its own page; "Bağla" and "Tamamla" its Kurulum
  const open = (id: string, tab?: ExtensionTab) => {
    void navigate(extensionLink(id, tab))
  }

  const textOf = (view: ExtensionView) => [
    t(`extensions.items.${view.entry.id}.name`),
    t(`extensions.items.${view.entry.id}.text`),
    t(`extensions.categories.${view.entry.category}`),
  ]
  const found = query ? views.filter((view) => matchesSearch(textOf(view), query)) : views
  const shown = tab === "all" ? found : found.filter((view) => view.entry.category === tab)
  const counts = countsOf(views)
  const overview = tab === "all" && !query
  const waiting = views.filter((view) => view.status === "attention")
  const connected = views.filter(
    (view) => view.entry.kind === "connect" && view.entry.mark && isRunning(view)
  )

  const name = plan?.package_name ?? (plan?.package_code ? packageName(plan.package_code) : null)
  const packageLine = (
    <span key="package" className="inline-flex flex-wrap items-baseline gap-x-2">
      {name ? (
        <span className="text-muted-foreground">
          <span className="font-medium text-foreground">
            {t("extensions.package.name", { name })}
          </span>
          {counts.notInPackage > 0
            ? ` · ${t("extensions.package.outside", { count: counts.notInPackage })}`
            : null}
        </span>
      ) : null}
      <Link
        {...packagesLink()}
        className="font-medium underline decoration-border underline-offset-4 hover:decoration-foreground"
      >
        {t(purchasesAllowed() ? "extensions.package.see" : "extensions.package.support")}
      </Link>
    </span>
  )

  const tabs = [
    { key: "all" as Tab, label: t("extensions.all"), count: found.length },
    ...EXTENSION_CATEGORIES.map((category) => ({
      key: category,
      label: t(`extensions.categories.${category}`),
      count: found.filter((view) => view.entry.category === category).length,
    })).filter((each) => each.count > 0),
  ]

  // On a phone the search is the page's, under the title: in the top bar it left the title
  // that shrinks into it on scroll one word cut short (2026-12-12)
  const mobile = useIsMobile()
  const bar = useMobileBar()
  const phone = mobile && bar.host
  const searchField = (
    <SearchInput
      value={query}
      onChange={(q) => {
        go({ q: q || undefined })
      }}
      placeholder={t("extensions.search")}
      className="sm:w-72"
    />
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("extensions.title")}
        meta={
          ready
            ? [
                <LiveDot key="on" tone="bg-success">
                  {t("extensions.summary.on", { count: counts.on })}
                </LiveDot>,
                ...(counts.attention > 0
                  ? [
                      <LiveDot key="attention" tone="bg-warning">
                        {t("extensions.summary.attention", { count: counts.attention })}
                      </LiveDot>,
                    ]
                  : []),
                packageLine,
              ]
            : undefined
        }
        action={phone ? undefined : searchField}
      />
      {phone ? searchField : null}
      {/* The categories as segments with their counts; they wrap on a narrow screen */}
      <div className="[&_[role=tablist]]:border-0 [&_[role=tablist]]:p-0">
        <FilterTabs
          tabs={tabs}
          value={tabs.some((each) => each.key === tab) ? tab : "all"}
          onChange={(next) => {
            go({ category: next === "all" ? undefined : next })
          }}
          label={t("extensions.categoriesLabel")}
        />
      </div>
      {!ready ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          {overview ? <AttentionBox views={waiting} /> : null}
          {overview ? <ConnectedServices views={connected.slice(0, CARDS)} /> : null}
          {shown.length === 0 ? (
            <p className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
              {t("extensions.noMatch", { search: query })}
            </p>
          ) : (
            byCategory(shown, EXTENSION_CATEGORIES).map((group) => (
              <section
                key={group.category}
                aria-labelledby={`extensions-${group.category}`}
                className="flex flex-col gap-2.5"
              >
                <div className="flex items-baseline justify-between px-0.5">
                  <h2 id={`extensions-${group.category}`} className="text-sm font-semibold">
                    {t(`extensions.categories.${group.category}`)}
                  </h2>
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {t("extensions.categoryCount", {
                      on: group.views.filter(isRunning).length,
                      total: group.views.length,
                    })}
                  </span>
                </div>
                <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                  {group.views.map((view) => (
                    <ExtensionRow
                      key={view.entry.id}
                      view={view}
                      toggler={toggler}
                      onOpen={(tab) => {
                        open(view.entry.id, tab)
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
      {toggler.confirm}
    </div>
  )
}

function LiveDot({ tone, children }: { tone: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${tone}`} />
      {children}
    </span>
  )
}
