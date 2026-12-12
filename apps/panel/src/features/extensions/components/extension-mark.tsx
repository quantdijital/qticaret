import { cn } from "@qticaret/admin-ui/lib/utils"
import type { ExtensionMark as Mark } from "../registry"

const SIZES = {
  /** In a row, beside the name. */
  row: { file: "h-7 w-[4.5rem] px-1", mono: "size-8 text-[11px]" },
  /** On a connected service's card. */
  card: { file: "h-9 w-32 justify-items-start", mono: "size-9 text-xs" },
  /** The page's head: a square tile, a wide logo contained inside it. */
  head: { file: "size-12 p-1.5", mono: "size-12 text-sm" },
} as const

/**
 * A service's mark: the brand's own file on a white tile, as its usage
 * rules ask (`public/marks/README.md`), or its initials on a plain tile
 * when there is no file; never a drawing of the brand.
 */
export function ExtensionMark({
  mark,
  size = "row",
  className,
}: {
  mark: Mark
  size?: keyof typeof SIZES
  className?: string
}) {
  if ("file" in mark) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "grid shrink-0 place-items-center rounded-md bg-white",
          size === "head" ? "ring-1 ring-border" : "",
          SIZES[size].file,
          className
        )}
      >
        <img
          src={`/marks/${mark.file}`}
          alt=""
          className={cn(
            "max-w-full object-contain",
            size === "head" ? "max-h-full" : "max-h-[70%]"
          )}
        />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-md bg-card font-semibold tracking-tight text-foreground ring-1 ring-border",
        SIZES[size].mono,
        className
      )}
    >
      {mark.mono}
    </span>
  )
}
