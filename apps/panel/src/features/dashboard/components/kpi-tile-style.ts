/**
 * Headline tiles two by two on a phone (adr/0094 §8), the summary's and
 * the reports': a tighter tile and a smaller figure, so a sum in lira
 * reads whole in half a phone's width. From sm up the tile is as it was
 * (admin-ui's KpiTile, which this work leaves alone).
 */
export const PHONE_TILE_CLASS =
  "bg-card max-sm:gap-2 max-sm:p-4 max-sm:[&_.truncate]:text-xl max-sm:[&_.truncate]:leading-7 max-sm:[&>span]:mt-0"

/** A tile's placeholder while the numbers load: never wider than half a phone. */
export const TILE_SKELETON_CLASS = "flex min-w-0 flex-col gap-3 bg-card p-4 sm:p-5"
