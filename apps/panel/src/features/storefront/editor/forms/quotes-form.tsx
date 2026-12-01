import { useTranslation } from "react-i18next"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { QUOTES_LIMITS as Q } from "@qticaret/types"
import type { QuoteItem, QuotesSection } from "@/features/storefront/api/layout"
import { TextField } from "./fields"
import type { SectionFormProps } from "./form-props"
import { ImageField } from "./image-field"
import { MarketingHeadFields, RowCard } from "./marketing-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.quotes"

/**
 * What customers say (satış sitesi planı d): the head, then one to twelve
 * quotes in order, each its words and who said it (required), their role
 * and company, an optional photo (else their initials) and the company's
 * mark. A quote is a real customer's words; the form asks for nothing a
 * rating would need. Columns, the lead and the frame are in "Diziliş".
 */
export function QuotesForm({ section, problems, onChange }: SectionFormProps<QuotesSection>) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const { min, max } = Q.items
  const setItems = (items: QuoteItem[], field?: string) => {
    onChange({ ...section, items }, field)
  }
  return (
    <div className="flex flex-col gap-5">
      <MarketingHeadFields
        section={section}
        words={S}
        limits={Q}
        problems={problems}
        onChange={onChange}
      />
      <ol aria-label={t(`${S}.items`)} className="flex flex-col gap-3">
        {section.items.map((item, index) => {
          const number = index + 1
          const at = `items.${String(index)}`
          const setItem = (next: Partial<QuoteItem>, field: string) => {
            setItems(
              section.items.map((each, other) => (other === index ? { ...each, ...next } : each)),
              `${at}.${field}`
            )
          }
          const text = (field: "role" | "company", max: number) => (
            <TextField
              id={PREVIEW_IDS.text(section.id, `${at}.${field}`)}
              label={t(`${S}.${field}`)}
              value={item[field]}
              max={max}
              tokens
              error={problem(problems[`${at}.${field}`], max)}
              onChange={(value) => {
                setItem({ [field]: value }, field)
              }}
            />
          )
          return (
            <RowCard
              key={index}
              items={section.items}
              index={index}
              name={t(`${S}.item`, { number })}
              min={min}
              onItems={setItems}
            >
              <TextField
                id={PREVIEW_IDS.text(section.id, `${at}.text`)}
                label={t(`${S}.text`)}
                value={item.text}
                max={Q.text}
                tokens
                multiline
                error={problem(problems[`${at}.text`], Q.text)}
                onChange={(value) => {
                  setItem({ text: value ?? "" }, "text")
                }}
              />
              <TextField
                id={PREVIEW_IDS.text(section.id, `${at}.name`)}
                label={t(`${S}.name`)}
                value={item.name}
                max={Q.name}
                tokens
                error={problem(problems[`${at}.name`], Q.name)}
                onChange={(value) => {
                  setItem({ name: value ?? "" }, "name")
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                {text("role", Q.role)}
                {text("company", Q.company)}
              </div>
              <ImageField
                id={PREVIEW_IDS.text(section.id, `${at}.photo`)}
                label={t(`${S}.photo`)}
                hint={t(`${S}.photoHint`)}
                image={item.photo}
                onChange={(photo) => {
                  setItem({ photo }, "photo")
                }}
              />
              <ImageField
                id={PREVIEW_IDS.text(section.id, `${at}.logo`)}
                label={t(`${S}.logo`)}
                hint={t(`${S}.logoHint`)}
                image={item.logo}
                onChange={(logo) => {
                  setItem({ logo }, "logo")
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
          setItems([
            ...section.items,
            { text: "", name: "", role: null, company: null, photo: null, logo: null },
          ])
        }}
      />
    </div>
  )
}
