import { useTranslation } from "react-i18next"
import { Badge } from "@qticaret/admin-ui/ui/badge"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { MarketplaceAttribute, MarketplaceChannel } from "@/features/marketplaces/api"
import { sourcesFor } from "@/features/marketplaces/mapping"
import type { BindingForm, BindingSource, OurAttribute } from "@/features/marketplaces/mapping"

const NONE = "__none__"

/**
 * One Trendyol attribute and where its value comes from: nothing yet (red
 * when Trendyol requires it), one of our attributes with its options
 * paired to Trendyol's values, one value for all, or free text.
 */
export function AttributeBindingRow({
  channel,
  attribute,
  binding,
  ours,
  missing,
  onChange,
}: {
  channel: MarketplaceChannel
  attribute: MarketplaceAttribute
  binding: BindingForm
  ours: readonly OurAttribute[]
  missing: boolean
  onChange: (next: BindingForm) => void
}) {
  const { t } = useTranslation()
  const B = `marketplaces.${channel}.binding`
  const id = `binding-${attribute.id}`
  const set = (changes: Partial<BindingForm>) => {
    onChange({ ...binding, ...changes })
  }
  const our = ours.find((each) => each.key === binding.attribute_key)
  const valueSelect = (value: string, onValue: (next: string) => void, label: string) => (
    <Select
      value={value || NONE}
      onValueChange={(next) => {
        onValue(next === NONE ? "" : next)
      }}
    >
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{t(`${B}.noValue`)}</SelectItem>
        {attribute.values.map((value) => (
          <SelectItem key={value.id} value={value.id}>
            {value.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-md border p-4",
        missing && "border-destructive/60 bg-destructive-soft"
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {attribute.name}
        </label>
        {attribute.required ? (
          <Badge variant={missing ? "destructive" : "secondary"}>{t(`${B}.required`)}</Badge>
        ) : null}
        {attribute.varianter ? <Badge variant="outline">{t(`${B}.varianter`)}</Badge> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          value={binding.source}
          onValueChange={(source) => {
            set({ source: source as BindingSource })
          }}
        >
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sourcesFor(attribute, binding.source).map((source) => (
              <SelectItem key={source} value={source}>
                {t(`${B}.sources.${source}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {binding.source === "attribute" ? (
          <Select
            value={binding.attribute_key || NONE}
            onValueChange={(key) => {
              set({ attribute_key: key === NONE ? "" : key, values: {} })
            }}
          >
            <SelectTrigger className="w-full" aria-label={t(`${B}.ourAttribute`)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t(`${B}.pickOurs`)}</SelectItem>
              {ours.map((each) => (
                <SelectItem key={each.key} value={each.key}>
                  {each.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : binding.source === "option" ? (
          <p className="text-sm">{t(`${B}.optionTitle`, { title: binding.option_title })}</p>
        ) : binding.source === "fixed" ? (
          valueSelect(
            binding.value_id,
            (value_id) => {
              set({ value_id })
            },
            t(`${B}.fixedValue`)
          )
        ) : binding.source === "custom" ? (
          <Input
            value={binding.custom_value}
            maxLength={500}
            aria-label={t(`${B}.customValue`)}
            placeholder={t(`${B}.customPlaceholder`)}
            onChange={(event) => {
              set({ custom_value: event.target.value })
            }}
          />
        ) : null}
      </div>
      {binding.source === "attribute" &&
      our &&
      our.options.length > 0 &&
      attribute.values.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-muted-foreground">{t(`${B}.pairHint`)}</p>
          <ul className="grid gap-2">
            {our.options.map((option) => (
              <li key={option.value} className="grid items-center gap-2 sm:grid-cols-2">
                <span className="text-sm">{option.label}</span>
                {valueSelect(
                  binding.values[option.value] ?? "",
                  (next) => {
                    set({ values: { ...binding.values, [option.value]: next } })
                  },
                  t(`${B}.pairFor`, { name: option.label })
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  )
}
