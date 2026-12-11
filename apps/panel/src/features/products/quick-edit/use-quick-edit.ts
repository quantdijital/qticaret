import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { saveVariantEdits } from "@/features/products/api/product-edit"
import { shopDefaultsQuery } from "@/features/products/api/lookups"
import { groupReasons } from "@/features/products/bulk/bulk-delete"
import type { DeleteFailure } from "@/features/products/bulk/bulk-delete"
import {
  changeCount,
  hasProblems,
  productChangeCount,
  productHasProblems,
  saveOf,
  variantEditsOf,
} from "./quick-drafts"
import type { QuickDraft, QuickDrafts, QuickProduct } from "./quick-drafts"
import { errorText } from "@/lib/errors"
import { sdk } from "@/lib/sdk"

const Q = "products.quickEdit"

export interface QuickEdit {
  on: boolean
  setOn: (on: boolean) => void
  locationId: string | null
  drafts: QuickDrafts
  /** Types a value on a product's row; the row is kept with it. */
  set: (product: QuickProduct, field: "price" | "stock" | "status", value: string) => void
  /** Values that differ from what is stored, across every page. */
  count: number
  invalid: boolean
  saving: boolean
  save: () => void
  /**
   * Saves one product's values at once (the phone's quick edit window,
   * adr/0094 §8); its row's drafts go with it. Whether it saved.
   */
  saveProduct: (draft: QuickDraft) => Promise<boolean>
  reset: () => void
}

/**
 * The list's quick edit: the drafts, and saving them product by product
 * (status, then the variants' price and shelf through the product page's
 * own save). What saved leaves the drafts; what the server refused stays,
 * its reasons in one message, so it can be fixed and saved again.
 */
export function useQuickEdit(): QuickEdit {
  const { t } = useTranslation()
  const client = useQueryClient()
  const defaults = useQuery(shopDefaultsQuery())
  const locationId = defaults.data?.locationId ?? null
  const [on, setOn] = useState(false)
  const [drafts, setDrafts] = useState<QuickDrafts>({})
  const [saving, setSaving] = useState(false)
  const set: QuickEdit["set"] = (product, field, value) => {
    setDrafts((was) => {
      const draft: QuickDraft = { ...(was[product.id] ?? { product }), [field]: value }
      return { ...was, [product.id]: draft }
    })
  }
  const count = changeCount(drafts, locationId)
  const saveOne = async (draft: QuickDraft) => {
    const { status, variant } = saveOf(draft, locationId)
    if (status) {
      await sdk.admin.product.update(draft.product.id, { status })
    }
    const edits = [...(variant ? [variant] : []), ...variantEditsOf(draft, locationId)]
    if (edits.length > 0) {
      await saveVariantEdits(draft.product.id, { edits, locationId })
    }
  }
  // Saves the drafts given; the ones refused stay (with the rest of the list's), reasons told
  const run = async (pending: QuickDraft[], alone = false): Promise<number> => {
    setSaving(true)
    const failed: DeleteFailure[] = []
    for (const draft of pending) {
      try {
        await saveOne(draft)
      } catch (failure) {
        failed.push({ id: draft.product.id, failure })
      }
    }
    const done = new Set(pending.map((draft) => draft.product.id))
    const kept = new Set(failed.map((item) => item.id))
    setDrafts((was) =>
      Object.fromEntries(Object.entries(was).filter(([id]) => !done.has(id) || kept.has(id)))
    )
    setSaving(false)
    await Promise.all(
      ["products", "inventory", "dashboard", "seo"].map((key) =>
        client.invalidateQueries({ queryKey: [key] })
      )
    )
    const saved = pending.length - failed.length
    if (saved > 0) {
      toast.success(t(`${Q}.saved`, { count: saved, formatted: formatCount(saved) }))
    }
    const [first] = failed
    if (alone && first) {
      // The window stays open with what was typed: the reason alone
      toast.error(errorText(t, first.failure))
    } else if (failed.length > 0) {
      toast.error(
        t(`${Q}.failed`, { count: failed.length, formatted: formatCount(failed.length) }),
        {
          description: groupReasons(failed, (failure) => errorText(t, failure))
            .slice(0, 3)
            .map(({ reason, count: times }) => `${reason} (${formatCount(times)})`)
            .join(" · "),
        }
      )
    }
    return failed.length
  }
  const save = () => {
    const pending = Object.values(drafts).filter(
      (draft) => productChangeCount(draft, locationId) > 0
    )
    if (pending.length === 0 || hasProblems(drafts, locationId)) {
      return
    }
    void run(pending)
  }
  const saveProduct = async (draft: QuickDraft): Promise<boolean> => {
    if (productChangeCount(draft, locationId) === 0 || productHasProblems(draft, locationId)) {
      return false
    }
    return (await run([draft], true)) === 0
  }
  return {
    on,
    setOn,
    locationId,
    drafts,
    set,
    count,
    invalid: hasProblems(drafts, locationId),
    saving,
    save,
    saveProduct,
    reset: () => {
      setDrafts({})
    },
  }
}
