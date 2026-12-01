import { useTranslation } from "react-i18next"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { LOGO_GRID_LIMITS as G } from "@qticaret/types"
import type { LogoGridItem, LogoGridSection } from "@/features/storefront/api/layout"
import { LAYOUT_LIMITS as L } from "@/features/storefront/api/layout"
import { TextField } from "./fields"
import type { SectionFormProps } from "./form-props"
import { ImageField } from "./image-field"
import { LinkField } from "./link-field"
import { MarketingHeadFields, RowCard } from "./marketing-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.logoGrid"

/**
 * The logo wall's content (satış sitesi planı c): the head, then two to
 * twenty-four marks in order, each a library picture (never an SVG), the
 * name it is read by (its picture's words too) and an optional link.
 * Columns, size, tiles, grey and the sliding row's speed are in "Diziliş".
 */
export function LogosForm({ section, problems, onChange }: SectionFormProps<LogoGridSection>) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const { min, max } = G.items
  const setItems = (items: LogoGridItem[], field?: string) => {
    onChange({ ...section, items }, field)
  }
  return (
    <div className="flex flex-col gap-5">
      <MarketingHeadFields
        section={section}
        words={S}
        limits={G}
        problems={problems}
        onChange={onChange}
      />
      <ol aria-label={t(`${S}.items`)} className="flex flex-col gap-3">
        {section.items.map((item, index) => {
          const number = index + 1
          const at = `items.${String(index)}`
          const setItem = (next: Partial<LogoGridItem>, field: string) => {
            setItems(
              section.items.map((each, other) => (other === index ? { ...each, ...next } : each)),
              `${at}.${field}`
            )
          }
          return (
            <RowCard
              key={index}
              items={section.items}
              index={index}
              name={t(`${S}.item`, { number })}
              min={min}
              onItems={setItems}
            >
              <ImageField
                id={PREVIEW_IDS.text(section.id, `${at}.image`)}
                label={t(`${S}.image`, { number })}
                hint={problem(problems[`${at}.image`]) ?? t(`${S}.imageHint`)}
                image={item.image}
                onChange={(image) => {
                  setItem({ image }, "image")
                }}
              />
              <TextField
                id={PREVIEW_IDS.text(section.id, `${at}.name`)}
                label={t(`${S}.name`)}
                hint={t(`${S}.nameHint`)}
                value={item.name}
                max={G.name}
                tokens
                error={problem(problems[`${at}.name`], G.name)}
                onChange={(name) => {
                  setItem({ name: name ?? "" }, "name")
                }}
              />
              <LinkField
                id={PREVIEW_IDS.text(section.id, `${at}.link`)}
                label={t(`${S}.link`)}
                link={item.link}
                error={problem(problems[`${at}.link`], L.label)}
                onChange={(link) => {
                  setItem({ link }, "link")
                }}
              />
            </RowCard>
          )
        })}
      </ol>
      <ListFooter
        label={t(`${S}.add`)}
        hint={t(`${S}.hint`, { min, max })}
        full={section.items.length >= max}
        onAdd={() => {
          setItems([...section.items, { image: null, name: "", link: null }])
        }}
      />
    </div>
  )
}
