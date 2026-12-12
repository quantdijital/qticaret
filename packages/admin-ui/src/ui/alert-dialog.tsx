import * as React from "react"
import { cn } from "../lib/utils"
import { AlertDialog as AlertDialogPrimitive } from "radix-ui"

import { Button } from "./button"
import { panelsWide } from "../hooks/use-sheet-drag"
import { findConfirmAnchor, placeBeside, trackConfirmAnchors } from "../lib/confirm-anchor"
import {
  DIALOG_FOOTER_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_SCROLL_CLASS,
  DIALOG_SIZE_CLASS,
  SheetHandle,
} from "./dialog-frame"
import type { DialogSize } from "./dialog-frame"

function AlertDialog({ ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

function AlertDialogPortal({ ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
}

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={cn(
        "fixed inset-0 z-(--z-overlay) bg-(--overlay) data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

// The button behind each press, for a question opening beside it
trackConfirmAnchors()

/**
 * Anchored (from `md` up): a small box beside the button that asked, no
 * veil over the page, a slight drop instead of a slide (the owner,
 * 2026-12-11: no box popping up in the middle). Set by `AlertDialogContent`
 * when it finds the button (`confirm-anchor.ts`).
 */
const ANCHORED_CLASS =
  "md:data-[anchored]:inset-auto md:data-[anchored]:h-auto md:data-[anchored]:max-h-[min(30rem,calc(100dvh-1rem))] md:data-[anchored]:w-[22rem] md:data-[anchored]:max-w-[calc(100vw-1rem)] md:data-[anchored]:duration-150 md:data-[anchored]:data-[state=open]:slide-in-from-right-0 md:data-[anchored]:data-[state=open]:slide-in-from-top-1 md:data-[anchored]:data-[state=closed]:slide-out-to-right-0 md:data-[anchored]:data-[state=closed]:slide-out-to-top-1"

/** Tighter inside an anchored box: 16 px around, 12 px between. */
const ANCHORED_SCROLL_CLASS =
  "md:group-data-[anchored]/alert:gap-3 md:group-data-[anchored]/alert:p-4"

/**
 * A question before an action. Beside the button that asked when there is
 * one; otherwise a side panel like any window (a shortcut, a route, a
 * phone, where it is a bottom sheet). `placement="panel"` always panels:
 * a question that wants typing ("type the name to delete").
 */
function AlertDialogContent({
  className,
  children,
  size = "sm",
  placement = "auto",
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content> & {
  size?: DialogSize
  placement?: "auto" | "panel"
}) {
  // Found as the box mounts (the question opening), before focus moves into it
  const place = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || placement === "panel" || !panelsWide()) {
        return
      }
      const anchor = findConfirmAnchor()
      if (anchor) {
        node.dataset["anchored"] = ""
        placeBeside(anchor, node)
      }
    },
    [placement]
  )
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        ref={place}
        data-slot="alert-dialog-content"
        data-placement="panel"
        data-sheet=""
        data-size={size}
        className={cn(
          DIALOG_PANEL_CLASS,
          DIALOG_SIZE_CLASS[size],
          ANCHORED_CLASS,
          "group/alert",
          className
        )}
        {...props}
      >
        <SheetHandle />
        <div className={cn(DIALOG_SCROLL_CLASS, ANCHORED_SCROLL_CLASS)}>{children}</div>
      </AlertDialogPrimitive.Content>
    </AlertDialogPortal>
  )
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(
        "grid grid-rows-[auto_1fr] place-items-start gap-2 text-left has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-6 sm:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr] md:group-data-[anchored]/alert:gap-1",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        DIALOG_FOOTER_CLASS,
        // Anchored: the two buttons right under the line, not pinned
        "md:group-data-[anchored]/alert:static md:group-data-[anchored]/alert:m-0 md:group-data-[anchored]/alert:p-0 md:group-data-[anchored]/alert:pt-1",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(
        "text-lg leading-snug font-semibold sm:group-has-data-[slot=alert-dialog-media]/alert:col-start-2 md:group-data-[anchored]/alert:text-[15px]",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function AlertDialogMedia({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        "mb-2 inline-flex size-16 items-center justify-center rounded-md bg-muted sm:row-span-2 *:[svg:not([class*='size-'])]:size-8",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Action> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Action
        data-slot="alert-dialog-action"
        className={cn(className)}
        {...props}
      />
    </Button>
  )
}

function AlertDialogCancel({
  className,
  variant = "cancel",
  size = "default",
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Cancel> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Cancel
        data-slot="alert-dialog-cancel"
        className={cn(className)}
        {...props}
      />
    </Button>
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
