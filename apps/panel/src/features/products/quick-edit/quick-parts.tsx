import { useTranslation } from "react-i18next"
import { InsetGroup, InsetItem, INSET_ROW, InsetRow } from "@/components/mobile/inset-group"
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
      <InsetGroup>
        <InsetItem>
          <div className={INSET_ROW}>
            <InsetRow label={t(`${Q}.status`)} value={<ProductStatusBadge status={stored} />} />
          </div>
        </InsetItem>
      </InsetGroup>
    )
  }
  const value: QuickStatus = draft.status ?? stored
  return (
    <InsetGroup>
      <InsetItem>
        <PublishedRow
          checked={value === "published"}
          changed={value !== stored}
          disabled={disabled}
          onChange={(published) => {
            onChange({ status: published ? "published" : "draft" })
          }}
        />
      </InsetItem>
    </InsetGroup>
  )
}

/** A product of one variant: its price, then its shelf, as the list's own cells take them. */
export function SolePart({ draft, edit, onChange }: PartProps & { edit: QuickEdit }) {
  const { t } = useTranslation()
  const stored = storedValues(draft.product, edit.locationId)
  const problems = draftProblems(draft, edit.locationId)
  return (
    <>
      <InsetGroup title={t(`${Q}.price`)}>
        <InsetItem>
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
        </InsetItem>
      </InsetGroup>
      <InsetGroup title={t(`${Q}.stock`)}>
        <InsetItem>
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
        </InsetItem>
      </InsetGroup>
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
          <InsetGroup key={variant.id} title={name} end={variant.title ? variant.sku : null}>
            <InsetItem>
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
            </InsetItem>
            <InsetItem>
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
            </InsetItem>
          </InsetGroup>,
        ]
      })}
    </>
  )
}
