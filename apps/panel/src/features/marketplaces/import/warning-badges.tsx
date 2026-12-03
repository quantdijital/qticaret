import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import type { ImportItem } from "@/features/marketplaces/import/import-api"

const W = "marketplaces.import.warnings"

/** The warnings a row shows as a badge: those the seller may have to act on. */
const BADGED: Readonly<Record<string, StatusTone>> = {
  stock_mismatch: "warning",
  price_missing: "warning",
  stock_skipped: "neutral",
  image_failed: "neutral",
  stock_resolved: "success",
  listing_unlinked: "warning",
  list_price_not_kept: "neutral",
}

const known = (warning: string) => /^[a-z_]{1,40}$/.test(warning)

/** A warning's sentence; one the panel does not know reads as "a warning". */
const sentenceKey = (warning: string) => `${W}.${known(warning) ? warning : "other"}`

/**
 * An item's warnings as small badges in a table row (the sentence on
 * hover and for screen readers); nothing without one worth a badge.
 */
export function WarningBadges({
  item,
}: {
  item: Pick<ImportItem, "warnings"> & Partial<Pick<ImportItem, "variants" | "status">>
}) {
  const { t } = useTranslation()
  // Before the import: a marketplace price of 0 or none is said at review (the product stays a draft)
  const priceless =
    item.status !== "done" &&
    (item.variants ?? []).some((variant) => variant.sale_price === null || variant.sale_price <= 0)
  const shown = [...new Set([...item.warnings, ...(priceless ? ["price_missing"] : [])])].filter(
    (warning) => warning in BADGED
  )
  if (shown.length === 0) {
    return null
  }
  return (
    <span className="flex flex-wrap gap-1" data-testid="import-warning-badges">
      {shown.map((warning) => (
        <span key={warning} title={t(sentenceKey(warning))}>
          <StatusBadge tone={BADGED[warning] ?? "neutral"}>
            {t(`${W}.badges.${warning}`)}
          </StatusBadge>
          <span className="sr-only">: {t(sentenceKey(warning))}</span>
        </span>
      ))}
    </span>
  )
}

/**
 * An item's warnings in its detail, each in a sentence; a product without
 * a price links to the product, where the price is entered (it stays a
 * draft until then).
 */
export function WarningList({ item }: { item: Pick<ImportItem, "warnings" | "product_id"> }) {
  const { t } = useTranslation()
  if (item.warnings.length === 0) {
    return null
  }
  return (
    <ul
      className="flex flex-col gap-1.5 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning-text"
      data-testid="import-warning-list"
    >
      {item.warnings.map((warning) => (
        <li key={warning}>
          {t(sentenceKey(warning), { defaultValue: t(`${W}.other`) })}
          {warning === "price_missing" && item.product_id ? (
            <>
              {" "}
              <Link
                to="/products/$id"
                params={{ id: item.product_id }}
                className="font-medium underline underline-offset-4"
              >
                {t(`${W}.enterPrice`)}
              </Link>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
