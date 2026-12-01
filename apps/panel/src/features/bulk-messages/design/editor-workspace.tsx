import { Maximize2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { DeviceToggle } from "@/features/bulk-messages/editor/preview-card"
import type { PreviewDevice } from "@/features/bulk-messages/editor/frame-document"
import { errorText } from "@/lib/errors"
import { BlockPalette } from "./block-palette"
import { BlockPanel } from "./block-panel"
import { CANVAS_WIDTH } from "./canvas-layout"
import type { CanvasDrag } from "./canvas-layout"
import { EmailCanvas } from "./email-canvas"
import { DESIGN_LIMITS } from "./model"
import type { AddableKind, DesignBlock, EmailDesign } from "./model"
import type { LiveRenderState } from "./use-live-render"

const D = "bulkMessages.design"

const kilobytes = (bytes: number) => Math.round(bytes / 1024)

type PanelProps = Omit<Parameters<typeof BlockPanel>[0], "block">

/**
 * The editor's three columns: the palette, the e-mail as canvas with its
 * screen toggle and size above it, the selected block's settings. Inline
 * the canvas scrolls in its own box and the settings stay in view; in
 * full screen (`wide`) every column fills the height and scrolls alone.
 */
export function EditorWorkspace({
  wide,
  design,
  kinds,
  live,
  device,
  onDevice,
  selected,
  focus,
  drag,
  onDrag,
  onSelect,
  onChange,
  onAdd,
  onRemove,
  onFullScreen,
  panel,
}: {
  wide: boolean
  design: EmailDesign
  kinds: readonly AddableKind[]
  live: LiveRenderState | null
  device: PreviewDevice
  onDevice: (device: PreviewDevice) => void
  selected: DesignBlock | null
  focus: { id: string } | null
  drag: CanvasDrag
  onDrag: (drag: CanvasDrag) => void
  onSelect: (id: string | null) => void
  onChange: (next: EmailDesign) => void
  onAdd: (kind: AddableKind, at?: number) => void
  onRemove: (index: number) => void
  /** Opens the full screen; none: this is it. */
  onFullScreen: (() => void) | null
  panel: PanelProps
}) {
  const { t } = useTranslation()
  const query = live?.query
  const data = query?.data
  const full = design.blocks.length >= DESIGN_LIMITS.blocks
  const lonely = design.blocks.every((block) => block.kind === "footer" || block.kind === "system")
  return (
    <div
      className={cn(
        "grid gap-4",
        wide
          ? "min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] p-4 lg:grid-cols-[11rem_minmax(0,1fr)_22rem] lg:grid-rows-1"
          : "lg:grid-cols-[5.5rem_minmax(0,1fr)_minmax(15rem,19rem)]"
      )}
    >
      <div className={cn(wide ? "min-h-0 overflow-y-auto" : "lg:sticky lg:top-4 lg:self-start")}>
        <BlockPalette
          kinds={kinds}
          full={full}
          wide={wide}
          onAdd={(kind) => {
            onAdd(kind)
          }}
          onDrag={onDrag}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {wide ? null : <DeviceToggle value={device} onChange={onDevice} />}
            {data ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {t(`${D}.preview.size`, { size: kilobytes(data.bytes) })}
              </span>
            ) : null}
            {live?.stale ? (
              <span className="text-xs text-muted-foreground" aria-live="polite">
                {t(`${D}.canvas.updating`)}
              </span>
            ) : null}
          </div>
          {onFullScreen ? (
            <Button type="button" variant="outline" size="sm" onClick={onFullScreen}>
              <Maximize2 />
              {t(`${D}.canvas.fullScreen`)}
            </Button>
          ) : null}
        </div>
        {data?.clipped ? (
          <p role="alert" className="text-[13px] text-warning-text">
            {t(`${D}.preview.clipped`, { size: kilobytes(data.bytes) })}
          </p>
        ) : null}
        {query?.isError ? (
          data ? (
            <p role="alert" className="text-[13px] text-destructive-text">
              {errorText(t, query.error)}
            </p>
          ) : (
            <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
          )
        ) : null}
        <div
          className={cn(
            "overflow-y-auto rounded-md border bg-muted p-3",
            wide ? "min-h-0 flex-1" : "max-h-[calc(100dvh-12rem)] min-h-64"
          )}
          onClick={(event) => {
            // A click beside the e-mail lets the block go
            if (!(event.target as Element).closest("[data-block-id]")) {
              onSelect(null)
            }
          }}
        >
          {lonely ? (
            <p className="mb-3 text-center text-[13px] text-muted-foreground">
              {t(`${D}.canvas.emptyHint`)}
            </p>
          ) : null}
          <EmailCanvas
            design={design}
            html={data?.html ?? null}
            width={CANVAS_WIDTH[device]}
            selected={selected?.id ?? null}
            focus={focus}
            drag={drag}
            onSelect={onSelect}
            onChange={onChange}
            onRemove={onRemove}
            onAdd={onAdd}
            onDrag={onDrag}
          />
        </div>
      </div>
      <div className={cn(wide ? "min-h-0 overflow-y-auto" : "lg:sticky lg:top-4 lg:self-start")}>
        <BlockPanel block={selected} {...panel} />
      </div>
    </div>
  )
}
