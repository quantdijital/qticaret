import { Link } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { RecordStepper } from "@qticaret/admin-ui/patterns/record-stepper"
import type { RecordSteps } from "@qticaret/admin-ui/patterns/record-stepper"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { DialogBody, DialogSection } from "@qticaret/admin-ui/ui/dialog"
import { ProductStatusBadge } from "@/features/products/components/product-status-badge"
import {
  draftProblems,
  productChangeCount,
  productHasProblems,
  soleVariant,
  storedValues,
  variantProblems,
  variantStored,
} from "./quick-drafts"
import type { QuickDraft, QuickProduct, QuickStatus, VariantValues } from "./quick-drafts"
import { PriceField, PublishedRow, StockField } from "./quick-fields"
import type { QuickEdit } from "./use-quick-edit"

const Q = "products.quickEdit"

interface QuickEditDialogProps {
  /** The product open in the window; null while it is closed. */
  product: QuickProduct | null
  /** Its place on the list's page: ‹ n / m › walks it. */
  steps: RecordSteps
  edit: QuickEdit
  onClose: () => void
}

/**
 * The phone's quick edit (adr/0094 §8): a product's price, stock and
 * whether it is published in the standard window (a sheet from the
 * bottom on a phone), saved at once through the list's own quick edit
 * (`use-quick-edit.ts`, the same rules and the same save). A product of
 * several variants takes each variant's price and count. Everything else
 * waits on the product's page, one tap away.
 */
export function QuickEditDialog({ product, steps, edit, onClose }: QuickEditDialogProps) {
  const { t } = useTranslation()
  // What is typed belongs to the product on screen; another one starts from its row's drafts
  const [typed, setTyped] = useState<QuickDraft | null>(null)
  const draft: QuickDraft | null = product
    ? typed?.product.id === product.id
      ? { ...typed, product }
      : (edit.drafts[product.id] ?? { product })
    : null
  const dirty = draft ? productChangeCount(draft, edit.locationId) > 0 : false
  const guard = useDiscardGuard(dirty)
  const change = (next: Partial<QuickDraft>) => {
    if (draft) {
      setTyped({ ...draft, ...next })
    }
  }
  const close = () => {
    setTyped(null)
    onClose()
  }
  return (
    <FormDialog
      open={product !== null}
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
      title={t(`${Q}.toggle`)}
      description={product?.title}
      size="sm"
      pane
      guard={guard}
      headerAction={
        <RecordStepper
          {...steps}
          disabled={edit.saving}
          onGo={(to) => {
            guard.guard(() => {
              setTyped(null)
              steps.onGo(to)
            })
          }}
          previousLabel={t(`${Q}.previous`)}
          nextLabel={t(`${Q}.next`)}
        />
      }
      dirty={dirty}
      saving={edit.saving}
      canSubmit={draft ? !productHasProblems(draft, edit.locationId) : false}
      onSubmit={() => {
        if (draft) {
          void edit.saveProduct(draft).then((saved) => {
            if (saved) {
              close()
            }
          })
        }
      }}
    >
      {product && draft ? (
        <DialogBody>
          <StatusPart draft={draft} disabled={edit.saving} onChange={change} />
          {soleVariant(product) ? (
            <SolePart draft={draft} edit={edit} onChange={change} />
          ) : (
            <VariantsPart draft={draft} edit={edit} onChange={change} />
          )}
          <Link
            to="/products/$id"
            params={{ id: product.id }}
            className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-primary-text hover:underline"
          >
            {t(`${Q}.openDetail`)}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </DialogBody>
      ) : null}
    </FormDialog>
  )
}

interface PartProps {
  draft: QuickDraft
  onChange: (next: Partial<QuickDraft>) => void
}

/** Published or draft; any other status is only shown. */
function StatusPart({ draft, disabled, onChange }: PartProps & { disabled: boolean }) {
  const stored = draft.product.status
  if (stored !== "published" && stored !== "draft") {
    return <ProductStatusBadge status={stored} />
  }
  const value: QuickStatus = draft.status ?? stored
  return (
    <PublishedRow
      checked={value === "published"}
      changed={value !== stored}
      disabled={disabled}
      onChange={(published) => {
        onChange({ status: published ? "published" : "draft" })
      }}
    />
  )
}

/** A product of one variant: its price and its shelf, as the list's own cells take them. */
function SolePart({ draft, edit, onChange }: PartProps & { edit: QuickEdit }) {
  const { t } = useTranslation()
  const stored = storedValues(draft.product, edit.locationId)
  const problems = draftProblems(draft, edit.locationId)
  return (
    <div className="grid grid-cols-2 gap-4">
      <PriceField
        label={t(`${Q}.price`)}
        value={draft.price ?? stored.price}
        stored={stored.price}
        invalid={problems.price}
        disabled={edit.saving}
        onChange={(price) => {
          onChange({ price })
        }}
      />
      <StockField
        label={t(`${Q}.stock`)}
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
    </div>
  )
}

/** A product of several variants: each one's price and shelf on its own line. */
function VariantsPart({ draft, edit, onChange }: PartProps & { edit: QuickEdit }) {
  const { t } = useTranslation()
  const problems = variantProblems(draft, edit.locationId)
  const set = (id: string, values: VariantValues) => {
    onChange({ variants: { ...draft.variants, [id]: { ...draft.variants?.[id], ...values } } })
  }
  return (
    <DialogSection title={t(`${Q}.variants`)}>
      <ul className="flex flex-col divide-y">
        {(draft.product.variants ?? []).flatMap((variant) => {
          if (!variant) {
            return []
          }
          const stored = variantStored(variant, edit.locationId)
          const typed = draft.variants?.[variant.id]
          const name = [variant.title, variant.sku].filter(Boolean).join(" · ") || variant.id
          return [
            <li key={variant.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
              <span className="truncate text-sm font-medium" title={name}>
                {name}
              </span>
              <div className="grid grid-cols-2 gap-4">
                <PriceField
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
                <StockField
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
              </div>
            </li>,
          ]
        })}
      </ul>
    </DialogSection>
  )
}
