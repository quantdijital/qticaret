import { useTranslation } from "react-i18next"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import type { FilterDef, FilterValue, FilterValues } from "@qticaret/admin-ui/patterns/filter-bar"
import { ORDER_STAGES } from "@/features/orders/api/orders"
import type { OrderStage } from "@/features/orders/api/orders"
import type { OrderFilterChange } from "@/features/orders/components/order-filters"

/** The phone's four views (spec §5): every order, what is to send, on its way, done. */
export const PHONE_SEGMENTS = [
  ["all", "all"],
  ["to_ship", "open"],
  ["shipped", "shipped"],
  ["delivered", "done"],
] as const satisfies readonly (readonly [OrderStage, string])[]

const SEGMENT_STAGES: readonly OrderStage[] = PHONE_SEGMENTS.map(([stage]) => stage)

interface Bar {
  filters: FilterDef[]
  values: FilterValues
  onChange: (key: string, value: FilterValue) => void
  onClear: () => void
}

/**
 * The order list's stages on a phone: four views in one full-width control,
 * the other stages (awaiting payment, planned, cancelled) a "Durum" filter
 * in the filter sheet, its chip shown only for one of those. Wider, the
 * list's tabs hold every stage and the bar is left as it is.
 */
export function usePhoneStages(
  stage: OrderStage,
  refilter: (next: OrderFilterChange) => void
): { segments: { key: OrderStage; label: string }[] | undefined; filterBar: (bar: Bar) => Bar } {
  const { t } = useTranslation()
  const phone = useIsMobile()
  if (!phone) {
    return { segments: undefined, filterBar: (bar) => bar }
  }
  const other = !SEGMENT_STAGES.includes(stage)
  return {
    segments: PHONE_SEGMENTS.map(([key, word]) => ({
      key,
      label: t(`mobile.orderViews.${word}`),
    })),
    filterBar: (bar) => ({
      filters: [
        {
          key: "stage",
          label: t("orders.columns.stage"),
          kind: "single",
          options: ORDER_STAGES.filter((key) => key !== "all").map((key) => ({
            value: key,
            label: t(`stage.${key}`),
          })),
        },
        ...bar.filters,
      ],
      values: { ...bar.values, stage: other ? stage : undefined },
      onChange: (key, value) => {
        if (key === "stage") {
          refilter({ stage: (value as OrderStage | undefined) ?? "all" })
          return
        }
        bar.onChange(key, value)
      },
      // The stage is a view, not one of the bar's filters: its own chip's × lets it go
      onClear: bar.onClear,
    }),
  }
}
