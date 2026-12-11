import { useTranslation } from "react-i18next"
import { InsetRow, InsetSection } from "@qticaret/admin-ui/patterns/inset-group"
import { ProductStatusBadge } from "@/features/products/components/product-status-badge"
import {
  draftProblems,
  soleVariant,
  storedValues,
  variantProblems,
  variantStored,
} from "./quick-drafts"
import type { QuickDraft, QuickStatus, VariantValues } from "./quick-drafts"
import { PriceRow, PublishedRow, StockRow } from "./quick-fields"
import type { QuickEdit } from "./use-quick-edit"

const Q = "products.quickEdit"

interface PartProps {
  draft: QuickDraft
  onChange: (next: Partial<QuickDraft>) => void
}

/** Published or draft as a switch row; any other status is only shown. */
export function StatusPart({ draft, disabled, onChange }: PartProps & { disabled: boolean }) {
  const { t } = useTranslation()
  const stored = draft.product.status
  if (stored !== "published" && stored !== "draft") {
    return (
      <InsetSection>
        <InsetRow title={t(`${Q}.status`)} end={<ProductStatusBadge status={stored} />} />
      </InsetSection>
    )
  }
  const value: QuickStatus = draft.status ?? stored
  return (
    <InsetSection>
      <PublishedRow
        checked={value === "published"}
        changed={value !== stored}
        disabled={disabled}
        onChange={(published) => {
          onChange({ status: published ? "published" : "draft" })
        }}
      />
    </InsetSection>
  )
}

/** A product of one variant: its price, then its shelf, as the list's own cells take them. */
export function SolePart({ draft, edit, onChange }: PartProps & { edit: QuickEdit }) {
  const { t } = useTranslation()
  const stored = storedValues(draft.product, edit.locationId)
  const problems = draftProblems(draft, edit.locationId)
  return (
    <>
      <InsetSection title={t(`${Q}.price`)}>
        <PriceRow
          label={t(`${Q}.salePrice`)}
          value={draft.price ?? stored.price}
          stored={stored.price}
          invalid={problems.price}
          disabled={edit.saving}
          onChange={(price) => {
            onChange({ price })
          }}
        />
      </InsetSection>
      <InsetSection title={t(`${Q}.stock`)}>
        <StockRow
          label={t(`${Q}.shelf`)}
          variant={soleVariant(draft.product)}
          locationId={edit.locationId}
          value={draft.stock ?? stored.stock}
          stored={stored.stock}
          invalid={problems.stock}
          disabled={edit.saving}
          onChange={(stock) => {
            onChange({ stock })
          }}
        />
      </InsetSection>
    </>
  )
}

/** A product of several variants: a group each, its price and its shelf. */
export function VariantsPart({ draft, edit, onChange }: PartProps & { edit: QuickEdit }) {
  const { t } = useTranslation()
  const problems = variantProblems(draft, edit.locationId)
  const set = (id: string, values: VariantValues) => {
    onChange({ variants: { ...draft.variants, [id]: { ...draft.variants?.[id], ...values } } })
  }
  return (
    <>
      {(draft.product.variants ?? []).flatMap((variant) => {
        if (!variant) {
          return []
        }
        const stored = variantStored(variant, edit.locationId)
        const typed = draft.variants?.[variant.id]
        const name = variant.title ?? variant.sku ?? variant.id
        return [
          <InsetSection
            key={variant.id}
            title={name}
            action={
              variant.title && variant.sku ? (
                <span className="text-[13px] text-muted-foreground">{variant.sku}</span>
              ) : null
            }
          >
            <PriceRow
              label={t(`${Q}.price`)}
              ariaLabel={t(`${Q}.priceOf`, { title: name })}
              value={typed?.price ?? stored.price}
              stored={stored.price}
              invalid={problems[variant.id]?.price ?? false}
              disabled={edit.saving}
              onChange={(price) => {
                set(variant.id, { price })
              }}
            />
            <StockRow
              label={t(`${Q}.stock`)}
              ariaLabel={t(`${Q}.stockOf`, { title: name })}
              variant={variant}
              locationId={edit.locationId}
              value={typed?.stock ?? stored.stock}
              stored={stored.stock}
              invalid={problems[variant.id]?.stock ?? false}
              disabled={edit.saving}
              onChange={(stock) => {
                set(variant.id, { stock })
              }}
            />
          </InsetSection>,
        ]
      })}
    </>
  )
}
