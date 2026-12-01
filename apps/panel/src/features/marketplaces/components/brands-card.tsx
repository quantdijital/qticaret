import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SearchPicker } from "@qticaret/admin-ui/patterns/search-picker"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  brandsQuery,
  searchRemoteBrands,
  useSaveBrandMap,
} from "@/features/marketplaces/listings-api"
import type { BrandMap } from "@/features/marketplaces/listings-api"
import { errorText } from "@/lib/errors"

const B = "marketplaces.brands"

/**
 * Our brands as the marketplace knows them (standard §4): each brand
 * picked from the marketplace's own list; cleared, the mapping goes. A
 * product whose brand is not mapped is stopped before sending.
 */
export function BrandsCard({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const brands = useQuery(brandsQuery(channel))
  const save = useSaveBrandMap(channel)

  const change = (brand: BrandMap, remote: { id: string; label: string } | null) => {
    save.mutate(
      { brandId: brand.id, remote_id: remote?.id ?? null, remote_name: remote?.label ?? null },
      {
        onSuccess: () => toast.success(t(`${B}.saved`, { name: brand.name })),
        onError: (error) => toast.error(errorText(t, error)),
      }
    )
  }

  return (
    <SectionCard title={t(`${B}.title`)} description={t(`${B}.description`)}>
      {brands.isError ? (
        <ErrorState text={errorText(t, brands.error)} onRetry={() => void brands.refetch()} />
      ) : !brands.data ? (
        <LoadingRows rows={3} />
      ) : brands.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t(`${B}.empty`)}</p>
      ) : (
        <ul className="divide-y">
          {brands.data.map((brand) => (
            <li key={brand.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 truncate text-sm font-medium">{brand.name}</span>
              <SearchPicker
                label={t(`${B}.pick`, { name: brand.name })}
                value={
                  brand.remote_id
                    ? { id: brand.remote_id, label: brand.remote_name ?? brand.remote_id }
                    : null
                }
                onChange={(remote) => {
                  change(brand, remote)
                }}
                search={async (q) =>
                  (await searchRemoteBrands(channel, q)).map((each) => ({
                    id: each.id,
                    label: each.name,
                  }))
                }
                queryKey={["marketplaces", channel, "remote-brands"]}
                placeholder={t(`${B}.placeholder`)}
                empty={t(`${B}.none`)}
                disabled={save.isPending}
                className="w-full sm:w-72"
              />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
