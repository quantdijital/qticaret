import { useQuery } from "@tanstack/react-query"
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
import { BlockAi } from "./block-ai"
import type { BlockAiTarget } from "./block-ai"
import { BlockList } from "./block-list"
import { BlockSettings } from "./block-settings"
import { BrandSettings } from "./brand-settings"
import { sectionQuery } from "@/features/settings/api/sections"
import type { EmailDesignSettings } from "./brand"
import { DESIGN_LIMITS, addableKinds, insertBlock, updateBlock } from "./model"
import type { AddableKind, EmailDesign } from "./model"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"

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
  addable,
  tokens,
  shopDetails = true,
  transactional = false,
  brand = true,
  ai = null,
}: {
  value: EmailDesign
  onChange: (next: EmailDesign) => void
  /**
   * What "Blok ekle" offers; an order e-mail offers nothing commercial (docs/27 M3).
   * None: every block, the HTML block only while the shop's setting has it on.
   */
  addable?: readonly AddableKind[]
  /** The texts' `{belirteç}`s besides the shop's; none: a campaign's `{ad}`. */
  tokens?: ExtraToken[]
  /** Whether the shop's details are offered as tokens. */
  shopDetails?: boolean
  /** An order e-mail (docs/27 M3): its footer has no way out, and the notes say so. */
  transactional?: boolean
  /** The shop-wide look below, folded; a page that shows it elsewhere leaves it out. */
  brand?: boolean
  /** The saved campaign a heading's or text's words may be asked for; none: no AI button. */
  ai?: BlockAiTarget | null
}) {
  const { t } = useTranslation()
  // The shop-wide setting (Marka ayarları > Gelişmiş) opens the HTML block
  const settings = useQuery({
    ...sectionQuery<EmailDesignSettings>("email_design"),
    enabled: addable === undefined,
  })
  // Read defensively: an answer without its values (a test double) keeps the block out
  const stored = settings.data?.values as Partial<EmailDesignSettings> | undefined
  const kinds = addable ?? addableKinds(stored?.allow_html_block === true)
  const [selected, setSelected] = useState<string | null>(
    value.blocks.find((block) => block.kind !== "header")?.id ?? null
  )
  const block = value.blocks.find((each) => each.id === selected) ?? null
  const full = value.blocks.length >= DESIGN_LIMITS.blocks
  const add = (kind: AddableKind) => {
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
                {kinds.map((kind) => (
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{t(`${D}.kinds.${block.kind}`)}</h3>
                {ai && (block.kind === "heading" || block.kind === "text") ? (
                  <BlockAi
                    key={block.id}
                    block={block}
                    target={ai}
                    onChange={(next) => {
                      onChange(updateBlock(value, next))
                    }}
                  />
                ) : null}
              </div>
              <BlockSettings
                key={block.id}
                block={block}
                tokens={tokens}
                shopDetails={shopDetails}
                transactional={transactional}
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
      {brand ? <BrandSettings /> : null}
    </div>
  )
}
