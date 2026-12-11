import type { LucideIcon } from "lucide-react"
import { KpiTile } from "@qticaret/admin-ui/patterns/kpi-tile"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { cn } from "@qticaret/admin-ui/lib/utils"
import {
  PHONE_TILE_CLASS,
  TILE_SKELETON_CLASS,
} from "@/features/dashboard/components/kpi-tile-style"

export interface ReportTile {
  key: string
  icon: LucideIcon
  label: string
  value: string
  hint?: string
}

const ROW = "grid gap-px overflow-hidden rounded-xl border bg-border shadow-card xl:grid-cols-4"

/**
 * A report's four headline numbers in one row of tiles, as the summary's
 * KPIs are drawn: two by two on a phone, unless an odd count would leave
 * a hole (adr/0094 §8).
 */
export function ReportTiles({ label, tiles }: { label: string; tiles: ReportTile[] | null }) {
  const paired = (tiles?.length ?? 4) % 2 === 0
  return (
    <section aria-label={label} className={cn(ROW, paired ? "grid-cols-2" : "sm:grid-cols-2")}>
      {tiles
        ? tiles.map((tile) => (
            <KpiTile
              key={tile.key}
              icon={tile.icon}
              label={tile.label}
              value={tile.value}
              {...(tile.hint ? { hint: tile.hint } : {})}
              className={paired ? PHONE_TILE_CLASS : "bg-card"}
            />
          ))
        : [0, 1, 2, 3].map((index) => (
            <div key={index} className={TILE_SKELETON_CLASS}>
              <Skeleton className="h-7 w-full max-w-32" />
              <Skeleton className="h-9 w-full max-w-40" />
            </div>
          ))}
    </section>
  )
}
