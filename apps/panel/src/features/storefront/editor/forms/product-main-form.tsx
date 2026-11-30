import { useTranslation } from "react-i18next"
import {
  PRODUCT_IMAGE_RATIOS,
  PRODUCT_THUMBS_PLACES,
  productImageRatioOf,
  productThumbsPlaceOf,
} from "@qticaret/types"
import type { ProductMainSection } from "@/features/storefront/api/layout-main"
import type { SectionFormProps } from "./form-props"
import { StepChoice } from "./step-choice"

const P = "storefront.editor.productMain"

/**
 * The product's own block: the gallery's picture shape (square, the
 * default and the page as before; landscape 4:3; portrait 3:4) and where
 * its thumbnails stand (below, the default and the page as before; in a
 * column to the left from 1440 px). A default leaves no field behind, so a
 * block left alone saves as before.
 */
export function ProductMainForm({ section, onChange }: SectionFormProps<ProductMainSection>) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-5">
      <StepChoice
        id={`${section.id}-image-ratio`}
        label={t(`${P}.image_ratio.label`)}
        term={t(`${P}.image_ratio.term`)}
        hint={t(`${P}.image_ratio.hint`)}
        steps={PRODUCT_IMAGE_RATIOS}
        value={productImageRatioOf(section.image_ratio)}
        fallback="square"
        nameOf={(step) => t(`${P}.image_ratio.${step}`)}
        onChange={(step) => {
          const next: ProductMainSection = { ...section, image_ratio: step }
          if (step === "square") {
            delete next.image_ratio
          }
          onChange(next)
        }}
      />
      <StepChoice
        id={`${section.id}-thumbs-place`}
        label={t(`${P}.thumbs_place.label`)}
        term={t(`${P}.thumbs_place.term`)}
        hint={t(`${P}.thumbs_place.hint`)}
        steps={PRODUCT_THUMBS_PLACES}
        value={productThumbsPlaceOf(section.thumbs_place)}
        fallback="below"
        nameOf={(step) => t(`${P}.thumbs_place.${step}`)}
        onChange={(step) => {
          const next: ProductMainSection = { ...section, thumbs_place: step }
          if (step === "below") {
            delete next.thumbs_place
          }
          onChange(next)
        }}
      />
    </div>
  )
}
