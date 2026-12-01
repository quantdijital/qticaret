import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { sectionQuery } from "@/features/settings/api/sections"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"
import type { PreviewDevice } from "@/features/bulk-messages/editor/frame-document"
import type { BlockAiTarget } from "./block-ai"
import { blockName } from "./block-names"
import type { EmailDesignSettings } from "./brand"
import { EditorWorkspace } from "./editor-workspace"
import type { CanvasDrag } from "./canvas-layout"
import { FullScreenEditor } from "./full-screen-editor"
import { addableKinds, insertBlock, removeBlock, updateBlock } from "./model"
import type { AddableKind, EmailDesign } from "./model"
import type { LiveRenderState } from "./use-live-render"

const D = "bulkMessages.design"

/**
 * The block editor (docs/27 M3) as a canvas: the e-mail itself in the
 * middle, drawn as it is sent, clicked, dragged and moved in place; the
 * blocks to add on its left, the selected block's settings on its right.
 * "Tam ekran" opens the same editor over the whole screen. A removed
 * block comes back with "Geri al".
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
  live = null,
  subject = "",
  onSave,
  saving = false,
}: {
  value: EmailDesign
  onChange: (next: EmailDesign) => void
  /**
   * What the palette offers; an order e-mail offers nothing commercial (docs/27 M3).
   * None: every block, the HTML block only while the shop's setting has it on.
   */
  addable?: readonly AddableKind[]
  /** The texts' `{belirteç}`s besides the shop's; none: a campaign's `{ad}`. */
  tokens?: ExtraToken[]
  /** Whether the shop's details are offered as tokens. */
  shopDetails?: boolean
  /** An order e-mail (docs/27 M3): its footer has no way out, and the notes say so. */
  transactional?: boolean
  /** The shop-wide look beside the canvas while nothing is selected. */
  brand?: boolean
  /** The saved campaign a heading's or text's words may be asked for; none: no AI button. */
  ai?: BlockAiTarget | null
  /** The server's drawing of what is typed; none: the blocks as plain cards. */
  live?: LiveRenderState | null
  /** The subject the full screen shows at its top. */
  subject?: string
  /** "Kaydet" in the full screen; none: no such button there. */
  onSave?: (() => void) | undefined
  saving?: boolean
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
  const [selected, setSelected] = useState<string | null>(null)
  const [device, setDevice] = useState<PreviewDevice>("desktop")
  const [drag, setDrag] = useState<CanvasDrag>(null)
  const [full, setFull] = useState(false)
  // A new object each time: the same block asked twice is focused twice
  const [focus, setFocus] = useState<{ id: string } | null>(null)
  // "Geri al" puts a block back into the e-mail as it is then, not as it was
  const current = useRef(value)
  useEffect(() => {
    current.current = value
  }, [value])
  const block = value.blocks.find((each) => each.id === selected) ?? null
  const add = (kind: AddableKind, at?: number) => {
    const place = at ?? (block ? value.blocks.indexOf(block) + 1 : undefined)
    const next = insertBlock(value, kind, place)
    const added = next.blocks.find((each) => !value.blocks.some((old) => old.id === each.id))
    onChange(next)
    if (added) {
      setSelected(added.id)
      setFocus({ id: added.id })
    }
  }
  const remove = (index: number) => {
    const gone = value.blocks[index]
    const next = removeBlock(value, index)
    if (!gone || next === value) {
      return
    }
    onChange(next)
    if (selected === gone.id) {
      setSelected(null)
    }
    toast(t(`${D}.canvas.removed`, { name: blockName(t, gone) }), {
      action: {
        label: t(`${D}.canvas.undo`),
        onClick: () => {
          const now = current.current
          if (!now.blocks.some((each) => each.id === gone.id)) {
            const blocks = [...now.blocks]
            blocks.splice(Math.min(index, blocks.length), 0, gone)
            onChange({ ...now, blocks })
            setSelected(gone.id)
            setFocus({ id: gone.id })
          }
        },
      },
    })
  }
  const workspace = (wide: boolean) => (
    <EditorWorkspace
      wide={wide}
      design={value}
      kinds={kinds}
      live={live}
      device={device}
      onDevice={setDevice}
      selected={block}
      focus={focus}
      drag={drag}
      onDrag={setDrag}
      onSelect={setSelected}
      onChange={onChange}
      onAdd={add}
      onRemove={remove}
      onFullScreen={
        wide
          ? null
          : () => {
              setFull(true)
            }
      }
      panel={{
        tokens,
        shopDetails,
        transactional,
        brand,
        ai,
        onChange: (next) => {
          onChange(updateBlock(value, next))
        },
      }}
    />
  )
  return full ? (
    <FullScreenEditor
      subject={live?.query.data?.subject ?? subject}
      device={device}
      onDevice={setDevice}
      selected={selected !== null}
      onDeselect={() => {
        setSelected(null)
      }}
      onSave={onSave}
      saving={saving}
      onClose={() => {
        setFull(false)
      }}
    >
      {workspace(true)}
    </FullScreenEditor>
  ) : (
    workspace(false)
  )
}
