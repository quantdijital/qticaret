import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./alert-dialog"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogSection,
  DialogTitle,
} from "./dialog"
import type { DialogSize } from "./dialog"

function renderDialog(size?: DialogSize) {
  render(
    <Dialog open>
      <DialogContent {...(size ? { size } : {})}>
        <DialogTitle>Başlık</DialogTitle>
        <DialogDescription>Açıklama</DialogDescription>
        <DialogBody list>
          <DialogSection title="Ürünler">
            <ul>
              <li>Şef bıçağı</li>
            </ul>
          </DialogSection>
        </DialogBody>
        <DialogFooter>
          <button type="button">Kaydet</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
  const box = screen.getByRole("dialog")
  return {
    box,
    scroll: box.querySelector<HTMLElement>("[data-slot=dialog-scroll]"),
    footer: screen.getByRole("button", { name: "Kaydet" }).closest("[data-slot=dialog-footer]"),
  }
}

/**
 * A window is a side panel from `md` up and a bottom sheet under it (the
 * owner, 2026-12-11: no box popping up in the middle of the screen).
 */
function expectPanel(box: HTMLElement) {
  expect(box).toHaveAttribute("data-placement", "panel")
  // Along the right edge, 8 px in, the full height, the cards' corners
  expect(box).toHaveClass("md:inset-y-2", "md:right-2", "md:left-auto", "md:rounded-xl")
  // Slides in from the side, never zooms; a fade alone with reduced motion
  expect(box).toHaveClass("md:data-[state=open]:slide-in-from-right")
  expect(box.className).not.toMatch(/zoom-in/)
  expect(box).toHaveClass("md:motion-reduce:data-[state=open]:slide-in-from-right-0")
  // A phone: a sheet along the bottom edge with a handle
  expect(box).toHaveClass("inset-x-0", "bottom-0", "data-[state=open]:slide-in-from-bottom")
  expect(box.querySelector("[data-slot=sheet-handle]")).toHaveClass("md:hidden")
  // The box holds still; what is inside scrolls, its close button stays put
  expect(box).toHaveClass("overflow-hidden")
}

describe("DialogContent", () => {
  it("is a side panel, a bottom sheet on a phone", () => {
    const { box, scroll } = renderDialog()
    expectPanel(box)
    expect(scroll).toHaveClass("overflow-y-auto", "flex-col")
  })

  it("is a form's width unless its size says otherwise", () => {
    const { box } = renderDialog()
    expect(box).toHaveAttribute("data-size", "md")
    expect(box).toHaveClass("md:max-w-(--dialog-width-md)")
    cleanup()
    const wide = renderDialog("lg").box
    expectPanel(wide)
    expect(wide).toHaveClass("md:max-w-(--dialog-width-lg)")
    expect(wide).not.toHaveClass("md:max-w-(--dialog-width-md)")
  })

  it("gives room around and between its parts (the owner, 2026-11-03: ferah)", () => {
    const { scroll } = renderDialog()
    // 24 px apart, inside 24 px of padding on a phone and 32 px from `md` up
    expect(scroll).toHaveClass("gap-6", "p-6", "md:p-8")
    expect(document.querySelector("[data-slot=dialog-body]")).toHaveClass("gap-5", "sm:min-h-44")
    expect(screen.getByRole("heading", { level: 3, name: "Ürünler" })).toBeInTheDocument()
  })

  it("keeps its title on top and its actions at the bottom edge", () => {
    const { footer } = renderDialog()
    render(<DialogHeader>Başlık</DialogHeader>)
    expect(document.querySelector("[data-slot=dialog-header]")).toHaveClass("sticky", "-top-8")
    expect(footer).toHaveClass("sticky", "-bottom-6", "mt-auto", "md:-bottom-8", "md:pb-8")
  })

  it("keeps the centred box only where asked", () => {
    render(
      <Dialog open>
        <DialogContent placement="center">
          <DialogTitle>Görsel</DialogTitle>
          <DialogDescription>Büyük</DialogDescription>
        </DialogContent>
      </Dialog>
    )
    const box = screen.getByRole("dialog")
    expect(box).toHaveAttribute("data-placement", "center")
    expect(box.querySelector("[data-slot=sheet-handle]")).toBeNull()
  })
})

describe("a pane dialog", () => {
  it("keeps its header and footer where they are and scrolls only its body (the owner, 2026-11-05)", () => {
    render(
      <Dialog open>
        <DialogContent size="xl" pane>
          <DialogTitle>Görsel seçin</DialogTitle>
          <DialogDescription>Kütüphane</DialogDescription>
          <DialogBody>
            <p>Izgara</p>
          </DialogBody>
          <DialogFooter>
            <button type="button">Seç</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
    const box = screen.getByRole("dialog")
    expect(box).toHaveAttribute("data-pane")
    expect(box).toHaveClass("md:max-w-(--dialog-width-xl)")
    expect(box.querySelector("[data-slot=dialog-scroll]")).toHaveClass(
      "group-data-[pane]/pane:overflow-hidden"
    )
    expect(box.querySelector("[data-slot=dialog-body]")).toHaveClass(
      "group-data-[pane]/pane:flex-1",
      "group-data-[pane]/pane:min-h-0",
      "group-data-[pane]/pane:overflow-y-auto"
    )
  })

  it("holds a phone sheet's height when fixed, so a tab or a record does not make it jump", () => {
    render(
      <Dialog open>
        <DialogContent size="lg" pane="fixed">
          <DialogTitle>Varyant</DialogTitle>
          <DialogDescription>Kırmızı</DialogDescription>
          <DialogBody>
            <p>Alanlar</p>
          </DialogBody>
        </DialogContent>
      </Dialog>
    )
    expect(screen.getByRole("dialog")).toHaveClass("max-md:h-[85dvh]", "md:h-[calc(100dvh-1rem)]")
  })
})

function renderConfirm() {
  render(
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogTitle>Silinsin mi?</AlertDialogTitle>
        <AlertDialogDescription>Geri alınamaz.</AlertDialogDescription>
        <AlertDialogFooter>
          <button type="button">Sil</button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  return screen.getByRole("alertdialog")
}

describe("AlertDialogContent", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("is a side panel when no button asked for it", () => {
    const box = renderConfirm()
    expectPanel(box)
    expect(box).not.toHaveAttribute("data-anchored")
    expect(box).toHaveClass("md:max-w-(--dialog-width-sm)")
  })

  it("opens beside the button that asked, on a wide screen", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query }))
    render(
      <button type="button" data-testid="opener">
        Sil
      </button>
    )
    const opener = screen.getByTestId("opener")
    opener.getBoundingClientRect = () =>
      ({ top: 100, bottom: 132, left: 600, right: 680, width: 80, height: 32 }) as DOMRect
    await userEvent.click(opener)
    const box = renderConfirm()
    expect(box).toHaveAttribute("data-anchored")
    // Under the button, inside the screen
    expect(box.style.top).toBe("138px")
    expect(box).toHaveClass("md:data-[anchored]:w-[22rem]")
  })
})
