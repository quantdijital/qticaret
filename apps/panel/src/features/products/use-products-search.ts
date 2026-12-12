import { useNavigate } from "@tanstack/react-router"
import type { ProductFilters } from "@/features/products/api/products"
import type { FilterValues } from "@/features/products/components/product-filters"

// The views the address holds
type Status = "all" | "draft" | "published"

export type ProductsSearchChange = {
  q?: string
  status?: Status
  page?: number
} & Partial<FilterValues>

/**
 * Changes Ürünler's address: the search, view, filters and page, the rest
 * kept; a change other than the page starts from the first (the caller
 * passes `page: 1`). Replaces the entry, as typing does.
 */
export function useProductsSearch(current: Omit<ProductFilters, "status"> & { status: Status }) {
  const navigate = useNavigate()
  const { q, status } = current
  return (next: ProductsSearchChange) => {
    const merged = { ...current, ...next }
    const view = next.status ?? status
    void navigate({
      to: "/products",
      search: {
        q: (next.q ?? q) || undefined,
        status: view === "all" ? undefined : view,
        page: next.page && next.page > 1 ? next.page : undefined,
        category: merged.category,
        brand: merged.brand,
        stock: merged.stock,
        missing: merged.missing,
        kind: merged.kind,
        sort: merged.sort,
      },
      replace: true,
    })
  }
}
