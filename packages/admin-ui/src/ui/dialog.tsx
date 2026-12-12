import * as React from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { cn } from "../lib/utils"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "./button"
import {
  DIALOG_CENTER_CLASS,
  DIALOG_CENTER_SIZE_CLASS,
  DIALOG_CLOSE_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_PANE_BODY_CLASS,
  DIALOG_PANE_CLASS,
  DIALOG_PANE_FIXED_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_SCROLL_CLASS,
  DIALOG_SIZE_CLASS,
  SheetHandle,
} from "./dialog-frame"
import type { DialogPane, DialogSize } from "./dialog-frame"

export {
  DIALOG_CENTER_CLASS,
  DIALOG_CLOSE_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_PANE_BODY_CLASS,
  DIALOG_PANE_CLASS,
  DIALOG_PANE_FIXED_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_SCROLL_CLASS,
  DIALOG_SIZE_CLASS,
}
export type { DialogPane, DialogSize }

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-(--z-overlay) bg-(--overlay) data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

/**
 * A window of the panel (docs/18 §4.3): a side panel from `md` up, a
 * bottom sheet with a handle under it (`dialog-frame.tsx`). Its one
 * column never grows past the box. `placement="center"` keeps the old
 * centred box for the few things that are not a record's window (the
 * command palette, a picture viewer, a full-screen editor).
 */
function DialogContent({
  className,
  children,
  size = "md",
  pane = false,
  placement = "panel",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  size?: DialogSize
  /** Header and footer fixed, the body scrolling between them; `"fixed"` also holds its height. */
  pane?: DialogPane
  placement?: "panel" | "center"
  showCloseButton?: boolean
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const close = showCloseButton ? (
    <DialogPrimitive.Close data-slot="dialog-close" className={DIALOG_CLOSE_CLASS}>
      <XIcon />
      <span className="sr-only">{t("common.close")}</span>
    </DialogPrimitive.Close>
  ) : null
  if (placement === "center") {
    return (
      <DialogPortal data-slot="dialog-portal">
        <DialogOverlay />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          data-placement="center"
          data-size={size}
          className={cn(DIALOG_CENTER_CLASS, DIALOG_CENTER_SIZE_CLASS[size], className)}
          {...props}
        >
          {children}
          {close}
        </DialogPrimitive.Content>
      </DialogPortal>
    )
  }
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-placement="panel"
        data-sheet=""
        data-size={size}
        data-pane={pane ? "" : undefined}
        className={cn(
          DIALOG_PANEL_CLASS,
          DIALOG_SIZE_CLASS[size],
          pane && DIALOG_PANE_CLASS,
          pane === "fixed" && DIALOG_PANE_FIXED_CLASS,
          className
        )}
        {...props}
      >
        <SheetHandle />
        <div data-slot="dialog-scroll" className={DIALOG_SCROLL_CLASS}>
          {children}
        </div>
        {close}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      // Stays at the top of what scrolls; clear of the close button in the corner
      className={cn(
        "sticky -top-8 z-10 -mx-6 -mt-8 -mb-2 flex flex-col gap-2 bg-background px-6 pt-8 pr-14 pb-2 text-left md:-mx-8 md:px-8 md:pr-16",
        className
      )}
      {...props}
    />
  )
}

/**
 * What sits between the header and the footer, its parts 20 px apart.
 * `list`: a dialog over a list of lines, held at a calm height from `sm`
 * up so a one-line list does not leave a strip. In a `pane` dialog it is
 * the part that scrolls.
 */
function DialogBody({
  className,
  list = false,
  ...props
}: React.ComponentProps<"div"> & { list?: boolean }) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "flex min-w-0 flex-col gap-5",
        list && "sm:min-h-44",
        DIALOG_PANE_BODY_CLASS,
        className
      )}
      {...props}
    />
  )
}

/** A titled part of a long dialog: what the lines below are, in a word or two. */
function DialogSection({
  title,
  description,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title: React.ReactNode
  description?: React.ReactNode
}) {
  return (
    <section
      data-slot="dialog-section"
      className={cn("flex min-w-0 flex-col gap-3", className)}
      {...props}
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  return (
    <div
      data-slot="dialog-footer"
      // A pane's footer under what scrolls: a line between them
      className={cn(DIALOG_FOOTER_CLASS, "group-data-[pane]/pane:border-t", className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t("common.close")}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-snug font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogSection,
  DialogTitle,
  DialogTrigger,
}
