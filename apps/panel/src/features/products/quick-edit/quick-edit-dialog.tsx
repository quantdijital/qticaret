import { Link } from "@tanstack/react-router"
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { RecordSteps } from "@qticaret/admin-ui/patterns/record-stepper"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@qticaret/admin-ui/ui/dialog"
import { INSET_PRESS_CLASS, InsetRow, InsetSection } from "@qticaret/admin-ui/patterns/inset-group"
import { ProductThumb } from "@/features/products/components/product-thumb"
import { productChangeCount, productHasProblems, soleVariant } from "./quick-drafts"
import type { QuickDraft, QuickProduct } from "./quick-drafts"
import { SolePart, StatusPart, VariantsPart } from "./quick-parts"
import type { QuickEdit } from "./use-quick-edit"

const Q = "products.quickEdit"

interface QuickEditDialogProps {
  /** The product open in the sheet; null while it is closed. */
  product: QuickProduct | null
  /** Its place on the list's page: ‹ › walks it. */
  steps: RecordSteps
  edit: QuickEdit
  onClose: () => void
}

/**
 * The phone's quick edit (adr/0094 §8, spec prototype 05): a sheet from
 * the bottom as tall as it holds, the product's picture and name over
 * grouped rows (published, price, the shelf with − n +; each variant's
 * own for a product of several), "Ürünün tüm ayrıntıları" to its page and
 * one "Kaydet" at the thumb. Saved through the list's own quick edit
 * (`use-quick-edit.ts`, the same rules and the same save).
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
  const { guard, confirm } = useDiscardGuard(dirty)
  const change = (next: Partial<QuickDraft>) => {
    if (draft) {
      setTyped({ ...draft, ...next })
    }
  }
  const close = () => {
    setTyped(null)
    onClose()
  }
  const go = (to: number) => {
    guard(() => {
      setTyped(null)
      steps.onGo(to)
    })
  }
  const sku = product ? soleVariant(product)?.sku : null
  const place =
    steps.total > 1
      ? t("products.quickEdit.position", { at: steps.index + 1, total: steps.total })
      : null
  const canSave = draft !== null && dirty && !productHasProblems(draft, edit.locationId)
  return (
    <>
      <Dialog
        open={product !== null}
        onOpenChange={(open) => {
          if (!open && !edit.saving) {
            guard(close)
          }
        }}
      >
        <DialogContent
          size="sm"
          pane
          showCloseButton={false}
          // The keyboard stays down until a field is tapped (spec §8)
          onOpenAutoFocus={(event) => {
            event.preventDefault()
          }}
          className="[&>[data-slot=dialog-scroll]]:gap-0 [&>[data-slot=dialog-scroll]]:p-0"
        >
          {product && draft ? (
            <form
              noValidate
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (canSave) {
                  void edit.saveProduct(draft).then((saved) => {
                    if (saved) {
                      close()
                    }
                  })
                }
              }}
            >
              <header className="flex items-center gap-3 px-4 pt-6 pb-3">
                <ProductThumb src={product.thumbnail} className="size-10 rounded-lg" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <DialogTitle className="truncate text-[17px] leading-[22px] font-semibold">
                    {product.title}
                  </DialogTitle>
                  <DialogDescription className="truncate text-sm text-muted-foreground tabular-nums">
                    {[sku, place].filter(Boolean).join(" · ") || t(`${Q}.toggle`)}
                  </DialogDescription>
                </div>
                {steps.total > 1 ? (
                  <div className="-mr-2 flex shrink-0 items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      disabled={steps.index <= 0 || edit.saving}
                      aria-label={t(`${Q}.previous`)}
                      onClick={() => {
                        go(steps.index - 1)
                      }}
                    >
                      <ChevronLeft className="size-6" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      disabled={steps.index >= steps.total - 1 || edit.saving}
                      aria-label={t(`${Q}.next`)}
                      onClick={() => {
                        go(steps.index + 1)
                      }}
                    >
                      <ChevronRight className="size-6" />
                    </Button>
                  </div>
                ) : null}
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-4">
                <StatusPart draft={draft} disabled={edit.saving} onChange={change} />
                {soleVariant(product) ? (
                  <SolePart draft={draft} edit={edit} onChange={change} />
                ) : (
                  <VariantsPart draft={draft} edit={edit} onChange={change} />
                )}
                <InsetSection>
                  <Link
                    to="/products/$id"
                    params={{ id: product.id }}
                    className={INSET_PRESS_CLASS}
                  >
                    <InsetRow title={t(`${Q}.openDetail`)} chevron />
                  </Link>
                </InsetSection>
              </div>
              <div className="border-t bg-background px-4 pt-3 pb-[max(0.75rem,var(--sab,0px))]">
                <Button
                  type="submit"
                  className="h-12.5 w-full rounded-xl text-base"
                  disabled={!canSave || edit.saving}
                >
                  {edit.saving ? <Loader2 className="animate-spin" /> : null}
                  {t("common.save")}
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
      {confirm}
    </>
  )
}
