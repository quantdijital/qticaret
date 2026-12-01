import { useTranslation } from "react-i18next"
import {
  RICH_TEXT_IMAGE_FITS,
  RICH_TEXT_IMAGE_FIT_DEFAULT,
  RICH_TEXT_IMAGE_WIDTHS,
  RICH_TEXT_IMAGE_WIDTH_DEFAULT,
  richTextImageFitOf,
  richTextImageWidthOf,
} from "@qticaret/types"
import type { RichTextSection } from "@/features/storefront/api/layout"
import { PanelGroup } from "../panel-header"
import { FIELD_IDS } from "./field-registry"
import type { FieldGroupName } from "./field-registry"
import { StepChoice } from "./step-choice"

const T = "storefront.editor.richText"

/**
 * "Görselli metin"'s picture in "Stil › Diziliş" (adr/0066: settings, their
 * defaults today's drawing): its column from 1024 px (5, 6 or 7 of 12) and
 * whether it is cropped to the text's height or shown whole. Only while
 * the variant is chosen; on a phone the picture is full width either way.
 */
export function RichTextGroups({
  section,
  reveal,
  onChange,
}: {
  section: RichTextSection
  reveal: (group: FieldGroupName) => number | null
  onChange: (section: RichTextSection) => void
}) {
  const { t } = useTranslation()
  if (section.variant !== "with_image") return null
  return (
    <PanelGroup name="layout" title={t("storefront.editor.panel.layout")} reveal={reveal("layout")}>
      <div className="flex flex-col gap-5">
        <StepChoice
          id={FIELD_IDS.content(section.id, "image_width")}
          label={t(`${T}.imageWidth`)}
          term={t(`${T}.imageWidthTerm`)}
          hint={t(`${T}.imageWidthHint`)}
          steps={RICH_TEXT_IMAGE_WIDTHS}
          value={richTextImageWidthOf(section.image_width)}
          fallback={RICH_TEXT_IMAGE_WIDTH_DEFAULT}
          nameOf={(step) => t(`${T}.imageWidths.${step}`)}
          onChange={(image_width) => {
            onChange({ ...section, image_width })
          }}
        />
        <StepChoice
          id={FIELD_IDS.content(section.id, "image_fit")}
          label={t(`${T}.imageFit`)}
          term={t(`${T}.imageFitTerm`)}
          hint={t(`${T}.imageFitHint`)}
          steps={RICH_TEXT_IMAGE_FITS}
          value={richTextImageFitOf(section.image_fit)}
          fallback={RICH_TEXT_IMAGE_FIT_DEFAULT}
          nameOf={(step) => t(`${T}.imageFits.${step}`)}
          onChange={(image_fit) => {
            onChange({ ...section, image_fit })
          }}
        />
      </div>
    </PanelGroup>
  )
}
