import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { formatCount, formatMoney } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { ProductListItem } from "@/features/products/api/products"
import { ProductStatusBadge } from "@/features/products/components/product-status-badge"
import { ProductThumb } from "@/features/products/components/product-thumb"
import { availableStock, priceRange } from "@/features/products/product-math"
import { publishScheduleOf } from "@/features/products/publish-schedule"

const CURRENCY = "try"
// As the list's stock column: low from here down
const LOW_STOCK = 5

/**
 * A product on a phone (spec §5): its picture, name and stock, the price
 * at the end and its state under it unless it is on sale. A tap opens its
 * quick edit window (adr/0094 §8); the name is the link for a keyboard.
 */
export function ProductMobileRow({
  product,
  onOpen,
}: {
  product: ProductListItem
  onOpen: (product: ProductListItem) => void
}) {
  const { t } = useTranslation()
  const stock = availableStock(product.variants)
  const range = priceRange(product.variants, CURRENCY)
  return (
    <>
      <ProductThumb src={product.thumbnail} className="size-11 rounded-lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/products/$id"
          params={{ id: product.id }}
          className="truncate text-[15px] font-medium"
          onClick={(event) => {
            event.stopPropagation()
            event.preventDefault()
            onOpen(product)
          }}
        >
          {product.title}
        </Link>
        <span
          className={cn(
            "truncate text-[13px] text-muted-foreground",
            stock !== null && stock <= LOW_STOCK && "font-medium text-warning-text"
          )}
        >
          {stock === null
            ? t("products.untracked")
            : t("products.inStock", { count: stock, formatted: formatCount(stock) })}
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="tabular text-[15px] font-medium">
          {range ? formatMoney(range.min, CURRENCY) : "—"}
        </span>
        {product.status === "published" ? null : (
          <ProductStatusBadge
            status={product.status}
            publishAt={publishScheduleOf(product).publish_at}
          />
        )}
      </div>
    </>
  )
}
