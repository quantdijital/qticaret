import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { KIND_ICONS } from "./block-names"
import type { CanvasDrag } from "./canvas-layout"
import { DESIGN_LIMITS } from "./model"
import type { AddableKind } from "./model"

const D = "bulkMessages.design"

/**
 * The blocks the e-mail may take (docs/27 M3): dragged onto the canvas
 * where they go, or clicked to go under the selected block. Only what
 * this e-mail allows is offered (an order e-mail nothing commercial, the
 * HTML block while the shop's setting has it on); a full e-mail none.
 */
export function BlockPalette({
  kinds,
  full,
  wide,
  onAdd,
  onDrag,
}: {
  kinds: readonly AddableKind[]
  full: boolean
  /** Names beside the icons (full screen); otherwise under them, small. */
  wide: boolean
  onAdd: (kind: AddableKind) => void
  onDrag: (drag: CanvasDrag) => void
}) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t(`${D}.canvas.palette`)} className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{t(`${D}.add`)}</span>
      <ul className={cn("grid gap-1", wide ? "grid-cols-1" : "grid-cols-2 lg:grid-cols-1")}>
        {kinds.map((kind) => {
          const Icon = KIND_ICONS[kind]
          const name = t(`${D}.kinds.${kind}`)
          return (
            <li key={kind}>
              <button
                type="button"
                draggable={!full}
                disabled={full}
                data-palette-kind={kind}
                aria-label={t(`${D}.canvas.addKind`, { name })}
                title={name}
                className={cn(
                  "flex w-full cursor-grab items-center rounded-md border bg-card text-left transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50",
                  wide
                    ? "gap-2 px-2.5 py-2 text-[13px]"
                    : "flex-col gap-1 px-1 py-2 text-[11px] leading-tight"
                )}
                onClick={() => {
                  onAdd(kind)
                }}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "copy"
                  event.dataTransfer.setData("text/plain", kind)
                  onDrag({ kind })
                }}
                onDragEnd={() => {
                  onDrag(null)
                }}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className={cn("min-w-0", wide ? "truncate" : "text-center break-words")}>
                  {name}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {full ? (
        <p className="text-xs text-muted-foreground">
          {t(`${D}.canvas.full`, { max: DESIGN_LIMITS.blocks })}
        </p>
      ) : null}
    </nav>
  )
}
