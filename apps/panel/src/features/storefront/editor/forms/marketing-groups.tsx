import { useTranslation } from "react-i18next"
import { scrollerSettingsOf } from "@qticaret/types"
import type { MarketingSection } from "@/features/storefront/api/layout"
import { PanelGroup } from "../panel-header"
import { FIELD_IDS } from "./field-registry"
import type { FieldGroupName } from "./field-registry"
import { MARKETING_KEYS, marketingSettings } from "./marketing-registry"
import { ScrollerFields } from "./scroller-fields"
import { SCROLLER_MAIN } from "./scroller-groups"
import { StepChoice } from "./step-choice"

type Reveal = (group: FieldGroupName) => number | null

/**
 * A marketing section's open "Diziliş" (satış sitesi planı a–d): its own
 * settings as `marketing-registry.ts` lists them, each with its reset and
 * in the settings search; the quotes' carousel adds the scroller kit's
 * "Kaydırma". Ground, alignment and width are the look's ("Görünüm").
 */
export function MarketingGroups({
  section,
  reveal,
  onChange,
}: {
  section: MarketingSection
  reveal: Reveal
  onChange: (section: MarketingSection) => void
}) {
  const { t } = useTranslation()
  const key = `storefront.editor.${MARKETING_KEYS[section.type]}`
  return (
    <>
      <PanelGroup
        name="layout"
        title={t("storefront.editor.panel.layout")}
        reveal={reveal("layout")}
      >
        {marketingSettings(section).map(({ name, field, steps, value, fallback }) => (
          <StepChoice<string>
            key={name}
            id={FIELD_IDS.content(section.id, field)}
            label={t(`${key}.${name}.label`)}
            term={t(`${key}.${name}.term`)}
            hint={t(`${key}.${name}.hint`)}
            steps={steps}
            value={value}
            fallback={fallback}
            nameOf={(step) => t(`${key}.${name}.${step}`)}
            onChange={(step) => {
              onChange({ ...section, [name]: step })
            }}
          />
        ))}
      </PanelGroup>
      {section.type === "quotes" && section.variant === "carousel" && (
        <PanelGroup
          name="scroll"
          title={t("storefront.editor.panel.scroll")}
          reveal={reveal("scroll")}
        >
          <ScrollerFields
            value={scrollerSettingsOf(section.scroller)}
            settings={SCROLLER_MAIN}
            fieldId={(setting) => FIELD_IDS.scroller(section.id, setting)}
            onChange={(scroller) => {
              onChange({ ...section, scroller })
            }}
          />
        </PanelGroup>
      )}
    </>
  )
}
