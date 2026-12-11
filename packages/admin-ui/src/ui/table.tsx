import * as React from "react"
import { cn } from "../lib/utils"

/**
 * Whether the box scrolls sideways (a wide table on a narrow screen): then
 * a keyboard must reach it to scroll it (WCAG 2.1.1, axe's
 * scrollable-region-focusable); a table that fits adds no tab stop.
 */
function useScrollsSideways(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [scrolls, setScrolls] = React.useState(false)
  React.useEffect(() => {
    const box = ref.current
    if (!box || typeof ResizeObserver === "undefined") {
      return
    }
    const measure = () => {
      setScrolls(box.scrollWidth > box.clientWidth)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    const table = box.firstElementChild
    if (table) {
      observer.observe(table)
    }
    return () => {
      observer.disconnect()
    }
  }, [ref])
  return scrolls
}

function Table({ className, ...props }: React.ComponentProps<"table">) {
  const box = React.useRef<HTMLDivElement>(null)
  const scrolls = useScrollsSideways(box)
  return (
    <div
      ref={box}
      data-slot="table-container"
      // A wide table scrolls sideways on a narrow screen by design (e2e/support/scroll.ts). Its
      // up-down axis is shut: `overflow-x-auto` alone makes it `auto` too, and a row's border then
      // scrolls it by a pixel at some zooms and screen densities (the owner on a Mac, 2026-11-24)
      data-scroll-area="x"
      className="relative w-full overflow-x-auto overflow-y-hidden"
      {...(scrolls ? { tabIndex: 0 } : {})}
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("[&_tr]:border-b", className)} {...props} />
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        // A faint divider and a faint hover: the rows read as one list, not a grid
        "border-b border-foreground/6 transition-colors duration-150 hover:bg-foreground/2 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted dark:border-foreground/8 dark:hover:bg-foreground/4",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle text-[13px] font-medium whitespace-nowrap text-foreground/60 [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap tabular-nums [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
