import { readFileSync } from "node:fs"
import { join } from "node:path"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { i18next } from "@/lib/i18n"
import { FullScreenEditor } from "@/features/bulk-messages/design/full-screen-editor"
import { EDITOR_SCREEN } from "@/features/storefront/editor/editor-layout"
import { EditorTopBar } from "@/features/storefront/editor/editor-top-bar"

// The stylesheets as written (a test's CSS imports come back empty)
const printCss = readFileSync(join(process.cwd(), "src/features/orders/print/print.css"), "utf8")
const globalsCss = readFileSync(join(process.cwd(), "src/styles/globals.css"), "utf8")

/*
 * The store app draws edge to edge (adr/0094): what a screen puts at its
 * very top sits under the status bar and the Dynamic Island, where it can
 * be neither read nor tapped. The theme editor's way out sat there and
 * left its user stuck (the owner, 2026-12-11). jsdom lays nothing out, so
 * these hold each full-screen surface to its safe-area padding by name
 * (`--sat` and friends, globals.css), as the shell's top bar has it.
 */

const t = i18next.t.bind(i18next)

describe("full-screen surfaces in the store app", () => {
  it("keeps the theme editor's bar, with its way out, below the status bar", () => {
    const onExit = vi.fn()
    render(
      <EditorTopBar
        layout="narrow"
        onExit={onExit}
        page="home"
        onPage={vi.fn()}
        view="edit"
        onView={vi.fn()}
        sidebar
        onSidebar={vi.fn()}
        canUndo={false}
        canRedo={false}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        status={null}
        tools={null}
        publish={null}
      />
    )

    const exit = screen.getByRole("button", { name: t("storefront.editor.exit") })
    const bar = exit.closest("header")
    expect(bar?.className).toContain("pt-[var(--sat)]")
    exit.click()
    expect(onExit).toHaveBeenCalledOnce()
  })

  it("keeps the editor's screen clear of the home bar and, sideways, of the notch", () => {
    expect(EDITOR_SCREEN).toContain("pb-[var(--sab)]")
    expect(EDITOR_SCREEN).toContain("pl-[var(--sal)]")
    expect(EDITOR_SCREEN).toContain("pr-[var(--sar)]")
  })

  it("keeps the e-mail design editor's close button below the status bar", () => {
    render(
      <FullScreenEditor
        subject="Kampanya"
        device="desktop"
        onDevice={vi.fn()}
        selected={false}
        onDeselect={vi.fn()}
        onSave={undefined}
        saving={false}
        onClose={vi.fn()}
      >
        <p>içerik</p>
      </FullScreenEditor>
    )

    const close = screen.getByRole("button", { name: t("bulkMessages.design.canvas.close") })
    expect(close.closest("header")?.className).toContain("var(--sat)")
  })

  it("keeps the print pages' toolbar, with its way back, below the status bar", () => {
    const toolbar = /\.print-toolbar\s*\{[^}]*\}/.exec(printCss)?.[0] ?? ""
    expect(toolbar).toContain("var(--sat")
  })
})

describe("long press in the store app", () => {
  it("selects no text and opens no callout, in the app only", () => {
    expect(globalsCss).toMatch(
      /:root\[data-native-app\] body\s*\{[^}]*user-select: none;[^}]*-webkit-touch-callout: none;/
    )
  })

  it("keeps what is typed in, and what is there to copy, selectable", () => {
    const rule = /:root\[data-native-app\]\s*:is\(([^)]*\)?[^)]*)\)\s*\{([^}]*)\}/.exec(globalsCss)
    expect(rule?.[1]).toContain("input")
    expect(rule?.[1]).toContain("textarea")
    expect(rule?.[1]).toContain("[contenteditable]")
    expect(rule?.[1]).toContain("[data-selectable]")
    expect(rule?.[2]).toContain("user-select: text;")
  })
})
