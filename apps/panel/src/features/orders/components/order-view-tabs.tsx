import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@qticaret/admin-ui/ui/tabs"
import { formatCount } from "@qticaret/admin-ui/lib/format"

export type OrderView = "current" | "legacy"

/**
 * The Orders page's two views (adr/0042 §4): the shop's own orders, and
 * the read-only archive moved in from its previous platform with how many
 * it holds. Drawn only when the archive has any; the open one is in the
 * address (`?part=legacy`), so a link or the back button lands on it.
 * Underlined as the page tabs are (`PageTabs`), wrapping on a phone.
 */
export function OrderViewTabs({
  view,
  legacyCount,
  onView,
  current,
  legacy,
}: {
  view: OrderView
  legacyCount: number
  onView: (view: OrderView) => void
  current: ReactNode
  legacy: ReactNode
}) {
  const { t } = useTranslation()
  const trigger =
    "h-9 flex-none rounded-none border-0 border-b-2 border-transparent px-3 after:hidden data-[state=active]:border-primary"
  return (
    <Tabs
      value={view}
      onValueChange={(chosen) => {
        onView(chosen === "legacy" ? "legacy" : "current")
      }}
      className="gap-6"
    >
      <TabsList
        variant="line"
        aria-label={t("orders.viewTabs.label")}
        className="h-auto w-full flex-wrap justify-start gap-x-1 gap-y-1 border-b pb-px group-data-[orientation=horizontal]/tabs:h-auto"
      >
        <TabsTrigger value="current" className={trigger}>
          {t("orders.viewTabs.current")}
        </TabsTrigger>
        <TabsTrigger value="legacy" className={trigger}>
          {t("orders.viewTabs.legacy")}{" "}
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {formatCount(legacyCount)}
          </span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="current" className="flex flex-col gap-6">
        {current}
      </TabsContent>
      <TabsContent value="legacy" className="flex flex-col gap-6">
        {legacy}
      </TabsContent>
    </Tabs>
  )
}
