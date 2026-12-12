import { useSheetDrag } from "../hooks/use-sheet-drag"
import { cn } from "../lib/utils"

/**
 * The panel's windows (docs/18 §4.3; the owner, 2026-12-11: no box popping
 * up in the middle). From `md` up a window is a side panel along the right
 * edge, 8 px in from the screen's edges with the cards' corners, sliding in
 * (220 ms, ease-out; a fade alone for reduced motion) over a light veil
 * that leaves the page in view. Under `md` it is a sheet from the bottom
 * edge with a handle (`SheetHandle`). The box itself does not scroll:
 * `DIALOG_SCROLL_CLASS` inside it does, so the close button stays put.
 */
export const DIALOG_PANEL_CLASS = cn(
  // A phone: a sheet along the bottom edge, as tall as it holds, its actions in reach
  "group/pane fixed inset-x-0 bottom-0 z-(--z-overlay) flex max-h-[calc(100dvh-0.5rem)] w-full flex-col overflow-hidden rounded-t-xl border-t bg-background shadow-lg outline-none",
  "max-md:data-[detent=full]:h-[calc(100dvh-0.5rem)]",
  "duration-200 ease-out data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom",
  // From `md`: the side panel
  "md:inset-y-2 md:right-2 md:left-auto md:h-[calc(100dvh-1rem)] md:max-h-none md:w-[calc(100%-1rem)] md:rounded-xl md:border md:duration-[220ms] md:data-[state=open]:slide-in-from-right md:data-[state=closed]:slide-out-to-right",
  "motion-reduce:data-[state=open]:slide-in-from-bottom-0 motion-reduce:data-[state=closed]:slide-out-to-bottom-0 md:motion-reduce:data-[state=open]:slide-in-from-right-0 md:motion-reduce:data-[state=closed]:slide-out-to-right-0"
)

/** What scrolls inside the panel: its parts 24 px apart inside 24 px (phone) or 32 px of padding. */
export const DIALOG_SCROLL_CLASS =
  "flex min-h-0 w-full flex-1 flex-col gap-6 overflow-y-auto overscroll-contain p-6 pt-8 md:p-8 group-data-[pane]/pane:overflow-hidden"

/**
 * How wide a panel is from `md` up (tokens `--dialog-width-*`, 420 / 560 /
 * 720 / 920 px): `sm` a confirm or a short form, `md` a form or a list of
 * lines, `lg` a table or two columns, `xl` a wide picker, a preview or a
 * flow of steps.
 */
export const DIALOG_SIZE_CLASS = {
  sm: "md:max-w-(--dialog-width-sm)",
  md: "md:max-w-(--dialog-width-md)",
  lg: "md:max-w-(--dialog-width-lg)",
  xl: "md:max-w-(--dialog-width-xl)",
} as const

export type DialogSize = keyof typeof DIALOG_SIZE_CLASS

/**
 * The old centred box, kept for what is not a record's window: the
 * command palette, a picture viewer, a full-screen editor.
 */
export const DIALOG_CENTER_CLASS =
  "fixed inset-x-0 bottom-0 z-(--z-overlay) grid max-h-dvh w-full grid-cols-[minmax(0,1fr)] gap-6 overflow-y-auto overscroll-contain rounded-t-xl border-t bg-background p-6 shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:inset-x-auto sm:top-[50%] sm:bottom-auto sm:left-[50%] sm:max-h-(--dialog-max-height) sm:w-[calc(100%-2rem)] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-xl sm:border sm:p-8"

/** A centred box's width from `sm` up. */
export const DIALOG_CENTER_SIZE_CLASS = {
  sm: "sm:max-w-(--dialog-width-sm)",
  md: "sm:max-w-(--dialog-width-md)",
  lg: "sm:max-w-(--dialog-width-lg)",
  xl: "sm:max-w-(--dialog-width-xl)",
} as const

/**
 * `pane`: the header and the footer stay where they are and only the body
 * scrolls (a long list, a long form).
 */
export const DIALOG_PANE_CLASS = "flex flex-col overflow-hidden"

/** `pane="fixed"`: on a phone held at most of the screen's height whatever it holds. */
export const DIALOG_PANE_FIXED_CLASS =
  "max-md:h-[85dvh] sm:h-(--dialog-max-height) md:h-[calc(100dvh-1rem)]"

/** `true`: as tall as its content, up to the max; `"fixed"`: always the max. */
export type DialogPane = boolean | "fixed"

/** The body of a `pane` window: what scrolls, running to the box's edges so its scrollbar does. */
export const DIALOG_PANE_BODY_CLASS =
  "group-data-[pane]/pane:-mx-6 group-data-[pane]/pane:min-h-0 group-data-[pane]/pane:flex-1 group-data-[pane]/pane:overflow-y-auto group-data-[pane]/pane:overscroll-contain group-data-[pane]/pane:px-6 md:group-data-[pane]/pane:-mx-8 md:group-data-[pane]/pane:px-8"

/**
 * Pinned to the bottom edge over what scrolls under it, the padding kept
 * around it; pushed to the bottom of a panel taller than what it holds.
 */
export const DIALOG_FOOTER_CLASS =
  "sticky -bottom-6 z-10 -mx-6 mt-auto -mb-6 flex flex-col-reverse gap-2 bg-background px-6 pt-4 pb-6 sm:flex-row sm:justify-end md:-bottom-8 md:-mx-8 md:-mb-8 md:px-8 md:pb-8"

/** The close button in the box's corner, level with the title. */
export const DIALOG_CLOSE_CLASS =
  "absolute top-4 right-4 z-20 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors outline-hidden hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none md:top-6 md:right-6 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

/** A bottom sheet's grip (phones only): drag down to close, up for the full height. */
export function SheetHandle() {
  const drag = useSheetDrag()
  return (
    <div
      data-slot="sheet-handle"
      aria-hidden="true"
      className="absolute inset-x-0 top-0 z-20 flex h-7 cursor-grab touch-none justify-center pt-2 md:hidden"
      {...drag}
    >
      <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
    </div>
  )
}
