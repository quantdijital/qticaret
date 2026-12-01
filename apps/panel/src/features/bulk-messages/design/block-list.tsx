import { ArrowDown, ArrowUp, Copy, GripVertical, Lock, Trash2, TriangleAlert } from "lucide-react"
import { useState } from "react"
import type { DragEvent } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { dropIndex } from "@/features/attributes/definition-list"
import type { DropPlace } from "@/features/attributes/definition-list"
import { docText } from "@/features/content/doc-text"
import {
  DESIGN_LIMITS,
  blockProblem,
  duplicateBlock,
  isFixed,
  isLocked,
  moveBlock,
  removeBlock,
} from "./model"
import type { DesignBlock, EmailDesign } from "./model"

const D = "bulkMessages.design"

// The upper half of a row drops before it, the lower half after
const placeOf = (event: DragEvent<HTMLElement>): DropPlace => {
  const box = event.currentTarget.getBoundingClientRect()
  return event.clientY < box.top + box.height / 2 ? "before" : "after"
}

/** A block's own words in its row, so two of a kind tell apart. */
function summaryOf(block: DesignBlock): string {
  switch (block.kind) {
    case "heading":
      return block.text
    case "text":
      return docText(block.doc)
    case "button":
      return block.label
    case "image":
      return block.alt
    case "coupon":
      return block.title ?? ""
    case "html":
      return block.code
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80)
    case "products":
    case "header":
    case "divider":
    case "spacer":
    case "social":
    case "footer":
    case "system":
      return ""
  }
}

/**
 * The e-mail's blocks in order (docs/27 M3): a row selects its block; the
 * handle drags it, the arrows move it (the keyboard's and a single
 * pointer's way, WCAG 2.5.7), then copy and delete. The footer stays last
 * and cannot be moved or deleted: the law asks for it in every marketing
 * e-mail. An order e-mail's system blocks (docs/27 M3) move but are never
 * copied or deleted: they carry the order itself.
 */
export function BlockList({
  design,
  selected,
  onSelect,
  onChange,
}: {
  design: EmailDesign
  selected: string | null
  onSelect: (id: string) => void
  onChange: (next: EmailDesign) => void
}) {
  const { t } = useTranslation()
  const [dragged, setDragged] = useState<number | null>(null)
  const [over, setOver] = useState<{ at: number; place: DropPlace } | null>(null)
  const full = design.blocks.length >= DESIGN_LIMITS.blocks
  const movable = design.blocks.filter((block) => !isFixed(block)).length
  return (
    <ul className="flex flex-col gap-1" aria-label={t(`${D}.blocks`)}>
      {design.blocks.map((block, index) => {
        const name =
          block.kind === "system"
            ? t(`${D}.system.${block.part}`, { defaultValue: t(`${D}.kinds.system`) })
            : t(`${D}.kinds.${block.kind}`)
        const fixed = isFixed(block)
        const locked = isLocked(block)
        const summary = summaryOf(block)
        const problem = blockProblem(block)
        const line = over?.at === index && dragged !== index ? over.place : null
        const active = selected === block.id
        return (
          <li
            key={block.id}
            data-block-row={block.kind}
            className={cn(
              "relative flex min-h-11 items-center gap-1 rounded-md border bg-card py-1 pr-1 pl-1 transition-colors",
              active ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50",
              dragged === index && "opacity-50"
            )}
            onDragOver={(event) => {
              if (dragged !== null && !fixed) {
                event.preventDefault()
                setOver({ at: index, place: placeOf(event) })
              }
            }}
            onDrop={(event) => {
              if (dragged !== null && !fixed) {
                event.preventDefault()
                onChange(moveBlock(design, dragged, dropIndex(dragged, index, placeOf(event))))
              }
              setDragged(null)
              setOver(null)
            }}
          >
            {line ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-x-1 z-10 h-0.5 bg-primary",
                  line === "before" ? "-top-1" : "-bottom-1"
                )}
              />
            ) : null}
            <span
              draggable={!fixed}
              aria-hidden="true"
              className={cn(
                "flex h-8 w-6 shrink-0 items-center justify-center text-muted-foreground",
                fixed ? "invisible" : "cursor-grab active:cursor-grabbing"
              )}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move"
                event.dataTransfer.setData("text/plain", block.id)
                setDragged(index)
              }}
              onDragEnd={() => {
                setDragged(null)
                setOver(null)
              }}
            >
              <GripVertical className="size-4" />
            </span>
            <button
              type="button"
              aria-pressed={active}
              className="flex min-w-0 flex-1 flex-col rounded-sm px-1 py-0.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onClick={() => {
                onSelect(block.id)
              }}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {name}
                {problem ? (
                  <TriangleAlert
                    className="size-3.5 text-warning-text"
                    aria-label={t(`${D}.problems.${problem}`)}
                  />
                ) : null}
              </span>
              {summary || locked ? (
                <span className="truncate text-xs text-muted-foreground">
                  {fixed ? t(`${D}.footerFixed`) : locked ? t(`${D}.systemFixed`) : summary}
                </span>
              ) : null}
            </button>
            {fixed ? (
              <span
                className="flex w-8 justify-center text-muted-foreground"
                title={t(`${D}.footerFixed`)}
              >
                <Lock className="size-4" aria-hidden="true" />
              </span>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={index === 0}
                  aria-label={t(`${D}.moveUp`, { name })}
                  onClick={() => {
                    onChange(moveBlock(design, index, index - 1))
                  }}
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={index >= movable - 1}
                  aria-label={t(`${D}.moveDown`, { name })}
                  onClick={() => {
                    onChange(moveBlock(design, index, index + 1))
                  }}
                >
                  <ArrowDown />
                </Button>
                {locked ? (
                  <span
                    className="flex w-16 justify-center text-muted-foreground"
                    title={t(`${D}.systemFixed`)}
                  >
                    <Lock className="size-4" aria-hidden="true" />
                  </span>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={full}
                      aria-label={t(`${D}.duplicate`, { name })}
                      onClick={() => {
                        onChange(duplicateBlock(design, index))
                      }}
                    >
                      <Copy />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive-text hover:text-destructive-text"
                      aria-label={t(`${D}.remove`, { name })}
                      onClick={() => {
                        onChange(removeBlock(design, index))
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}
