import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { RowActions } from "@/features/settings/components/storefront-rows"
import type { MarketingSection } from "@/features/storefront/api/layout"
import { LAYOUT_LIMITS as L } from "@/features/storefront/api/layout"
import type { Problem } from "@/features/storefront/layout/problems"
import { F, TextField } from "./fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

/**
 * What the marketing sections' forms share (satış sitesi planı a–d): the
 * head (title, intro, the small upper line), a row's card with its move
 * and remove buttons, and a row's on/off ("öne çıkar", "yakında").
 */

export function MarketingHeadFields<T extends MarketingSection>({
  section,
  words,
  limits,
  problems,
  onChange,
}: {
  section: T
  /** The type's words (`storefront.editor.<key>`). */
  words: string
  limits: { eyebrow: number; intro: number }
  problems: Readonly<Record<string, Problem>>
  onChange: (section: T, field?: string) => void
}) {
  const { t } = useTranslation()
  const problem = useProblemText()
  return (
    <>
      <TextField
        id={`${section.id}-title`}
        label={t(`${F}.title`)}
        term={t(`${F}.titleTerm`)}
        value={section.title}
        max={L.title}
        hint={t(`${words}.titleHint`)}
        tokens
        error={problem(problems["title"], L.title)}
        onChange={(title) => {
          onChange({ ...section, title }, "title")
        }}
      />
      <TextField
        id={PREVIEW_IDS.text(section.id, "intro")}
        label={t(`${words}.intro`)}
        value={section.intro}
        max={limits.intro}
        tokens
        multiline
        error={problem(problems["intro"], limits.intro)}
        onChange={(intro) => {
          onChange({ ...section, intro }, "intro")
        }}
      />
      <TextField
        id={PREVIEW_IDS.text(section.id, "eyebrow")}
        label={t("storefront.editor.marketing.eyebrow")}
        hint={t("storefront.editor.marketing.eyebrowHint")}
        value={section.eyebrow ?? null}
        max={limits.eyebrow}
        tokens
        error={problem(problems["eyebrow"], limits.eyebrow)}
        onChange={(eyebrow) => {
          onChange({ ...section, eyebrow }, "eyebrow")
        }}
      />
    </>
  )
}

/** One row of a list: its name, move and remove buttons, then its fields. */
export function RowCard<I>({
  items,
  index,
  name,
  min,
  onItems,
  children,
}: {
  items: readonly I[]
  index: number
  name: string
  min: number
  onItems: (items: I[]) => void
  children: ReactNode
}) {
  const item = items[index] as I
  return (
    <li className="flex flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{name}</span>
        <RowActions
          index={index}
          count={items.length}
          item={name}
          removable={items.length > min}
          onMove={(to) => {
            const next = items.filter((_, place) => place !== index)
            next.splice(to, 0, item)
            onItems(next)
          }}
          onRemove={() => {
            onItems(items.filter((_, place) => place !== index))
          }}
        />
      </div>
      {children}
    </li>
  )
}

/** A row's on/off beside its name ("Öne çıkar", "Yakında"). */
export function RowSwitch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}
