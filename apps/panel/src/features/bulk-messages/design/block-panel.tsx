import { MousePointerClick } from "lucide-react"
import { useTranslation } from "react-i18next"
import { BlockAi } from "./block-ai"
import type { BlockAiTarget } from "./block-ai"
import { blockName } from "./block-names"
import { BlockSettings } from "./block-settings"
import { BrandSettings } from "./brand-settings"
import type { DesignBlock } from "./model"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"

const D = "bulkMessages.design"

/**
 * The right of the canvas: the selected block's settings, its words
 * asked of AI where it has words; with nothing selected, how to start
 * and the look every e-mail of the shop shares ("Marka ayarları").
 */
export function BlockPanel({
  block,
  tokens,
  shopDetails,
  transactional,
  brand,
  ai,
  onChange,
}: {
  block: DesignBlock | null
  tokens: ExtraToken[] | undefined
  shopDetails: boolean
  transactional: boolean
  brand: boolean
  ai: BlockAiTarget | null
  onChange: (next: DesignBlock) => void
}) {
  const { t } = useTranslation()
  if (!block) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2 rounded-md border border-dashed p-5 text-center">
          <MousePointerClick className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-[13px] text-muted-foreground">{t(`${D}.pick`)}</p>
        </div>
        {brand ? <BrandSettings /> : null}
      </div>
    )
  }
  return (
    <section aria-label={t(`${D}.settings`)} className="flex flex-col gap-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{blockName(t, block)}</h3>
        {ai && (block.kind === "heading" || block.kind === "text") ? (
          <BlockAi key={block.id} block={block} target={ai} onChange={onChange} />
        ) : null}
      </div>
      <BlockSettings
        key={block.id}
        block={block}
        tokens={tokens}
        shopDetails={shopDetails}
        transactional={transactional}
        onChange={onChange}
      />
    </section>
  )
}
