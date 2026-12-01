import { ResponsiveImage } from "@qticaret/ui"
import type { ReviewedProductView, Translate } from "@qticaret/ui"

/**
 * The product a review is about, at the card's foot: its picture (a fixed
 * 48 px square, a plain tile when it has none) and its name under "about",
 * one link. The reviews page's cards and the home grid's (`product_image:
 * thumb`) draw the same foot.
 */
export function ReviewedProduct({ product, t }: { product: ReviewedProductView; t: Translate }) {
  return (
    <a
      href={product.path}
      className="group flex min-h-14 items-center gap-3 border-t border-rule pt-3 no-underline"
    >
      <span className="relative size-12 shrink-0 overflow-hidden rounded-inner bg-media-deep">
        {product.image && (
          <ResponsiveImage
            image={{ ...product.image, alt: "" }}
            sizes="48px"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-xs text-text-3">{t("reviews.about")}</span>
        <span className="line-clamp-2 text-sm leading-snug font-semibold transition-colors duration-(--dur-micro) group-hover:text-text-2">
          {product.label}
        </span>
      </span>
    </a>
  )
}
