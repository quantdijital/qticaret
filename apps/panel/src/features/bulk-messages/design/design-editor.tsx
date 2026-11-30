import { Plus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { BlockList } from "./block-list"
import { BlockSettings } from "./block-settings"
import { BrandSettings } from "./brand-settings"
import { ADDABLE, DESIGN_LIMITS, insertBlock, updateBlock } from "./model"
import type { EmailDesign } from "./model"

const D = "bulkMessages.design"

/**
 * The block editor (docs/27 M3): the blocks in order on one side, the
 * selected block's settings on the other; "Blok ekle" puts a new block
 * under the selected one. The look shared by every e-mail (colour, font,
 * logo) waits below, folded: it is the shop's, not this e-mail's.
 */
export function DesignEditor({
  value,
  onChange,
}: {
  value: EmailDesign
  onChange: (next: EmailDesign) => void
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(
    value.blocks.find((block) => block.kind !== "header")?.id ?? null
  )
  const block = value.blocks.find((each) => each.id === selected) ?? null
  const full = value.blocks.length >= DESIGN_LIMITS.blocks
  const add = (kind: (typeof ADDABLE)[number]) => {
    const at = block ? value.blocks.indexOf(block) + 1 : undefined
    const next = insertBlock(value, kind, at)
    const added = next.blocks.find((each) => !value.blocks.some((old) => old.id === each.id))
    onChange(next)
    if (added) {
      setSelected(added.id)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t(`${D}.blocks`)}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={full}>
                  <Plus />
                  {t(`${D}.add`)}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {ADDABLE.map((kind) => (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => {
                      add(kind)
                    }}
                  >
                    {t(`${D}.kinds.${kind}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <BlockList
            design={value}
            selected={selected}
            onSelect={setSelected}
            onChange={(next) => {
              onChange(next)
              if (selected && !next.blocks.some((each) => each.id === selected)) {
                setSelected(null)
              }
            }}
          />
        </div>
        <section
          aria-label={t(`${D}.settings`)}
          className="flex flex-col gap-3 rounded-md border p-4"
        >
          {block ? (
            <>
              <h3 className="text-sm font-semibold">{t(`${D}.kinds.${block.kind}`)}</h3>
              <BlockSettings
                key={block.id}
                block={block}
                onChange={(next) => {
                  onChange(updateBlock(value, next))
                }}
              />
            </>
          ) : (
            <p className="text-[13px] text-muted-foreground">{t(`${D}.pick`)}</p>
          )}
        </section>
      </div>
      <BrandSettings />
    </div>
  )
}
