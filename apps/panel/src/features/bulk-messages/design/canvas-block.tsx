import { ArrowDown, ArrowUp, Copy, GripVertical, Lock, Trash2, TriangleAlert } from "lucide-react"
import type { CSSProperties, DragEvent } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { blockName, summaryOf } from "./block-names"
import { blockProblem, isFixed, isLocked } from "./model"
import type { DesignBlock } from "./model"

const D = "bulkMessages.design"

/** What a block's toolbar may do: the canvas checks the e-mail's rules. */
export interface BlockMoves {
  up: boolean
  down: boolean
  copy: boolean
}

/**
 * A block on the canvas (docs/27 M3): the layer over its drawn place,
 * clicked to select it. Pointed at or selected it shows its name and a
 * small toolbar: the handle that drags it, the arrows that move it (the
 * keyboard's and a single pointer's way, WCAG 2.5.7), copy and delete.
 * The footer stays last and an order e-mail's parts are never deleted:
 * a lock says so. Without a drawing (`box` none) it is a plain card.
 */
export function CanvasBlock({
  block,
  box,
  selected,
  anySelected,
  dragging,
  moves,
  empty,
  onSelect,
  onMove,
  onCopy,
  onRemove,
  onDragStart,
  onDragEnd,
}: {
  block: DesignBlock
  box: CSSProperties | null
  selected: boolean
  /** Some block is selected: only its toolbar shows, a pointed one only its outline. */
  anySelected: boolean
  dragging: boolean
  moves: BlockMoves
  /** Drawn as an empty strip: its settings are not finished, or what it shows is gone. */
  empty: boolean
  onSelect: () => void
  onMove: (by: -1 | 1) => void
  onCopy: () => void
  onRemove: () => void
  onDragStart: (event: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
}) {
  const { t } = useTranslation()
  const name = blockName(t, block)
  const fixed = isFixed(block)
  const locked = isLocked(block)
  const problem = blockProblem(block)
  const summary = summaryOf(block)
  return (
    <div
      data-block-id={block.id}
      data-block-kind={block.kind}
      className={cn(
        "group/block",
        box ? "absolute inset-x-0" : "relative min-h-12 rounded-md border bg-card",
        dragging && "opacity-40"
      )}
      style={box ?? undefined}
    >
      <button
        type="button"
        data-canvas-hit=""
        aria-pressed={selected}
        aria-label={t(`${D}.canvas.block`, { name })}
        className={cn(
          "absolute inset-0 z-0 h-full w-full cursor-pointer rounded-xs outline-offset-0 transition-[box-shadow,background-color] duration-150",
          "hover:shadow-[inset_0_0_0_2px_var(--color-primary)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-primary)] focus-visible:outline-none",
          selected && "shadow-[inset_0_0_0_2px_var(--color-primary)]",
          (empty || (!box && problem)) && "bg-muted/60"
        )}
        onClick={onSelect}
      />
      {!box || empty ? (
        <span className="pointer-events-none relative z-[1] flex h-full min-h-12 flex-col justify-center px-3 text-left">
          <span className="flex items-center gap-1.5 text-[13px] font-medium">
            {name}
            {problem ? (
              <TriangleAlert className="size-3.5 text-warning-text" aria-hidden="true" />
            ) : null}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {problem ? t(`${D}.problems.${problem}`) : summary || t(`${D}.canvas.emptyBlock`)}
          </span>
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -top-px left-0 z-[2] rounded-br-md rounded-tl-xs bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground opacity-0 transition-opacity",
            "group-hover/block:opacity-100 group-focus-within/block:opacity-100",
            selected && "opacity-100"
          )}
        >
          {name}
        </span>
      )}
      <div
        role="toolbar"
        aria-label={t(`${D}.canvas.tools`, { name })}
        className={cn(
          "absolute top-1 right-1 z-[3] flex items-center gap-0.5 rounded-md border bg-popover p-0.5 shadow-sm",
          selected
            ? "visible"
            : anySelected
              ? "invisible"
              : "invisible group-focus-within/block:visible group-hover/block:visible"
        )}
      >
        {fixed ? (
          <span
            className="flex size-7 items-center justify-center text-muted-foreground"
            title={t(`${D}.footerFixed`)}
            aria-label={t(`${D}.footerFixed`)}
            role="img"
          >
            <Lock className="size-3.5" />
          </span>
        ) : (
          <>
            {/* Dragged with a pointer; the arrows beside it are the keyboard's way */}
            <button
              type="button"
              draggable
              title={t(`${D}.canvas.dragBlock`, { name })}
              aria-label={t(`${D}.canvas.dragBlock`, { name })}
              aria-describedby="email-canvas-keys"
              className="flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              onClick={onSelect}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            >
              <GripVertical className="size-4" />
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!moves.up}
              aria-label={t(`${D}.moveUp`, { name })}
              onClick={() => {
                onMove(-1)
              }}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!moves.down}
              aria-label={t(`${D}.moveDown`, { name })}
              onClick={() => {
                onMove(1)
              }}
            >
              <ArrowDown />
            </Button>
            {locked ? (
              <span
                className="flex size-7 items-center justify-center text-muted-foreground"
                title={t(`${D}.systemFixed`)}
                aria-label={t(`${D}.systemFixed`)}
                role="img"
              >
                <Lock className="size-3.5" />
              </span>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!moves.copy}
                  aria-label={t(`${D}.duplicate`, { name })}
                  onClick={onCopy}
                >
                  <Copy />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive-text hover:text-destructive-text"
                  aria-label={t(`${D}.remove`, { name })}
                  onClick={onRemove}
                >
                  <Trash2 />
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
