import { useMutation, useQueryClient } from "@tanstack/react-query"
import { EyeOff, Send } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { SwipeAction } from "@qticaret/admin-ui/patterns/mobile-row"
import { sdk } from "@/lib/sdk"
import { useCan } from "@/features/auth/api/staff"
import type { ProductListItem } from "@/features/products/api/products"
import { hapticLight } from "@/lib/app/haptics"
import { errorText } from "@/lib/errors"

type Status = "draft" | "published"

/**
 * A phone row's swipe on Ürünler (spec §5): publish or take back, as the
 * row's ⋯ menu does, with "Geri al" on the toast that says it. The server
 * holds the publish rules: a refusal comes back as its sentence. Nothing
 * that deletes; none for a role that may not edit the catalogue.
 */
export function useProductSwipe(): ((product: ProductListItem) => SwipeAction[]) | undefined {
  const { t } = useTranslation()
  const client = useQueryClient()
  const canEdit = useCan("catalog")
  const status = useMutation({
    mutationFn: ({ id, to }: { id: string; to: Status }) =>
      sdk.admin.product.update(id, { status: to }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ["products"] })
    },
  })
  const set = (product: ProductListItem, to: Status, undo: boolean) => {
    status.mutate(
      { id: product.id, to },
      {
        onSuccess: () => {
          if (!undo) {
            return
          }
          const back: Status = to === "published" ? "draft" : "published"
          toast.success(
            t(to === "published" ? "products.detail.published" : "products.detail.unpublished"),
            {
              action: {
                label: t("mobile.swipe.undo"),
                onClick: () => {
                  set(product, back, false)
                },
              },
            }
          )
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }
  if (!canEdit) {
    return undefined
  }
  return (product) => {
    const published = product.status === "published"
    return [
      {
        key: "status",
        label: t(published ? "products.detail.unpublish" : "products.detail.publish"),
        icon: published ? EyeOff : Send,
        tone: "ink",
        onRun: () => {
          hapticLight()
          set(product, published ? "draft" : "published", true)
        },
      },
    ]
  }
}
