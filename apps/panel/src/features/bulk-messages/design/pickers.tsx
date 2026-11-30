import { useQuery } from "@tanstack/react-query"
import { X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { SearchPicker } from "@qticaret/admin-ui/patterns/search-picker"
import type { PickerOption } from "@qticaret/admin-ui/patterns/search-picker"
import { Button } from "@qticaret/admin-ui/ui/button"
import { sdk } from "@/lib/sdk"
import { DESIGN_LIMITS } from "./model"

const D = "bulkMessages.design"

const searchProducts = async (q: string): Promise<PickerOption[]> =>
  (
    await sdk.admin.product.list({ limit: 20, fields: "id,title,status", ...(q ? { q } : {}) })
  ).products.map((product) => ({
    id: product.id,
    label: product.title,
    inactive: product.status !== "published",
  }))

// Only a promotion with a code can be shown as one; an automatic one applies by itself
const searchPromotions = async (q: string): Promise<PickerOption[]> =>
  (
    await sdk.admin.promotion.list({
      limit: 20,
      fields: "id,code,is_automatic,status",
      ...(q ? { q } : {}),
    })
  ).promotions
    .filter((promotion) => !promotion.is_automatic && Boolean(promotion.code))
    .map((promotion) => ({
      id: promotion.id,
      label: promotion.code ?? "",
      inactive: promotion.status !== "active",
    }))

/** The picked products' names, read once for the list (the block keeps ids only). */
function useProductNames(ids: readonly string[]) {
  return useQuery({
    queryKey: ["bulk-messages", "design-products", [...ids].sort()],
    queryFn: async () =>
      new Map(
        (
          await sdk.admin.product.list({ id: [...ids], limit: ids.length, fields: "id,title" })
        ).products.map((product) => [product.id, product.title] as const)
      ),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  })
}

/** The products block's list: picked from the catalogue, each removable; six at most. */
export function ProductsPicker({
  ids,
  onChange,
}: {
  ids: string[]
  onChange: (ids: string[]) => void
}) {
  const { t } = useTranslation()
  const names = useProductNames(ids)
  const full = ids.length >= DESIGN_LIMITS.productsPerBlock
  return (
    <Field
      label={t(`${D}.fields.products`)}
      htmlFor="design-products"
      hint={t(`${D}.fields.productsHint`, { max: DESIGN_LIMITS.productsPerBlock })}
    >
      <div className="flex flex-col gap-2">
        {ids.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {ids.map((id) => (
              <li key={id} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
                <span className="min-w-0 flex-1 truncate">{names.data?.get(id) ?? id}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t(`${D}.fields.productRemove`, { name: names.data?.get(id) ?? id })}
                  onClick={() => {
                    onChange(ids.filter((each) => each !== id))
                  }}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <SearchPicker
          id="design-products"
          value={null}
          disabled={full}
          onChange={(choice) => {
            if (choice && !ids.includes(choice.id)) {
              onChange([...ids, choice.id])
            }
          }}
          search={searchProducts}
          queryKey={["bulk-messages", "design-product-options"]}
          placeholder={t(`${D}.fields.productPick`)}
          empty={t(`${D}.fields.productNone`)}
          inactiveNote={t(`${D}.fields.productDraft`)}
        />
      </div>
    </Field>
  )
}

/** The coupon block's promotion: one with a code; its code is read when the e-mail goes. */
export function CouponPicker({
  id,
  onChange,
}: {
  id: string | null
  onChange: (id: string | null) => void
}) {
  const { t } = useTranslation()
  const picked = useQuery({
    queryKey: ["bulk-messages", "design-promotion", id],
    queryFn: async () =>
      (await sdk.admin.promotion.list({ id: [id ?? ""], limit: 1, fields: "id,code" }))
        .promotions[0] ?? null,
    enabled: id !== null,
    staleTime: 5 * 60_000,
  })
  const value: PickerOption | null =
    id !== null ? { id, label: picked.data?.code ?? t(`${D}.fields.couponLoading`) } : null
  return (
    <Field
      label={t(`${D}.fields.coupon`)}
      htmlFor="design-coupon"
      hint={t(`${D}.fields.couponHint`)}
    >
      <SearchPicker
        id="design-coupon"
        value={value}
        onChange={(choice) => {
          onChange(choice?.id ?? null)
        }}
        search={searchPromotions}
        queryKey={["bulk-messages", "design-promotion-options"]}
        placeholder={t(`${D}.fields.couponPick`)}
        empty={t(`${D}.fields.couponNone`)}
        inactiveNote={t(`${D}.fields.couponInactive`)}
      />
    </Field>
  )
}
