import { QueryClientProvider } from "@tanstack/react-query"
import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { clientWith } from "@/features/bulk-messages/bulk-messages.fixtures"
import { DesignEditor } from "./design-editor"
import type { EmailDesign } from "./model"

const fetchMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() })
)

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))

const START: EmailDesign = {
  type: "email",
  version: 1,
  blocks: [
    { kind: "heading", id: "ttl1", text: "Kış indirimi", level: 1, align: "left" },
    { kind: "button", id: "btn1", label: "Alışverişe başla", href: "/", align: "center" },
    { kind: "footer", id: "footer" },
  ],
}

let latest: EmailDesign = START

function Harness({ onSave }: { onSave?: (() => void) | undefined }) {
  const [value, setValue] = useState(START)
  return (
    <DesignEditor
      value={value}
      subject="Kış indirimi başladı"
      onSave={onSave}
      onChange={(next) => {
        latest = next
        setValue(next)
      }}
    />
  )
}

function renderEditor(onSave?: () => void) {
  render(
    <QueryClientProvider client={clientWith()}>
      <Harness onSave={onSave} />
    </QueryClientProvider>
  )
}

const order = () =>
  Array.from(document.querySelectorAll("[data-block-kind]")).map((row) =>
    row.getAttribute("data-block-kind")
  )

const hit = (name: string) => screen.getByRole("button", { name: `${name} bloğu` })

describe("DesignEditor as a canvas (docs/27 M3)", () => {
  beforeEach(() => {
    latest = START
    fetchMock.mockReset()
    toast.mockReset()
  })

  it("selects a block on the canvas and opens its settings; nothing selected shows the hint", async () => {
    const user = userEvent.setup()
    renderEditor()
    expect(screen.getByText("Düzenlemek için e-postada bir bloğa tıklayın.")).toBeInTheDocument()
    await user.click(hit("Başlık"))
    expect(hit("Başlık")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByLabelText("Başlık metni")).toBeInTheDocument()
  })

  it("adds a block from the palette under the selected one and selects it", async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(hit("Başlık"))
    await user.click(screen.getByRole("button", { name: "Ayırıcı çizgi ekle" }))
    expect(order()).toEqual(["heading", "divider", "button", "footer"])
    expect(screen.getByText("İnce bir çizgi; ayarı yok.")).toBeInTheDocument()
    // The keyboard follows the new block: its shortcuts work at once
    expect(hit("Ayırıcı çizgi")).toHaveFocus()
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    expect(order()).toEqual(["divider", "heading", "button", "footer"])
    await user.keyboard("{Delete}")
    expect(order()).toEqual(["heading", "button", "footer"])
  })

  it("names the drag handle and the phone view, and shows only the selected block's toolbar", async () => {
    const user = userEvent.setup()
    renderEditor()
    expect(screen.getByRole("button", { name: "Başlık bloğunu sürükle" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Telefon" })).toBeInTheDocument()
    const tools = (name: string) =>
      screen.getByRole("toolbar", { name: `${name} bloğunun araçları` })
    // Nothing selected: a pointed block shows its toolbar
    expect(tools("Düğme")).toHaveClass("group-hover/block:visible")
    await user.click(hit("Başlık"))
    expect(tools("Başlık")).toHaveClass("visible")
    expect(tools("Düğme")).toHaveClass("invisible")
    expect(tools("Düğme")).not.toHaveClass("group-hover/block:visible")
  })

  it("drops a palette block on the canvas, never under the footer", () => {
    renderEditor()
    const canvas = screen.getByRole("group", { name: "E-posta tuvali" })
    const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" }
    fireEvent.dragStart(screen.getByRole("button", { name: "Boşluk ekle" }), { dataTransfer })
    // jsdom's drag events carry no pointer place: the drop lands below every block
    for (const kind of ["dragOver", "drop"] as const) {
      const event = createEvent[kind](canvas, { dataTransfer })
      Object.defineProperty(event, "clientY", { value: 500 })
      fireEvent(canvas, event)
    }
    expect(order()).toEqual(["heading", "button", "spacer", "footer"])
  })

  it("moves a block with its toolbar and keeps the footer last", async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(screen.getByRole("button", { name: "Başlık bloğunu aşağı taşı" }))
    expect(order()).toEqual(["button", "heading", "footer"])
    expect(screen.getByRole("button", { name: "Başlık bloğunu aşağı taşı" })).toBeDisabled()
    await user.click(screen.getByRole("button", { name: "Başlık bloğunu yukarı taşı" }))
    expect(order()).toEqual(["heading", "button", "footer"])
  })

  it("walks, moves, removes and lets go with the keyboard; a removal comes back with Geri al", async () => {
    const user = userEvent.setup()
    renderEditor()
    hit("Başlık").focus()
    await user.keyboard("{ArrowDown}")
    expect(hit("Düğme")).toHaveAttribute("aria-pressed", "true")
    expect(hit("Düğme")).toHaveFocus()
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    expect(order()).toEqual(["button", "heading", "footer"])
    expect(hit("Düğme")).toHaveFocus()
    await user.keyboard("{Delete}")
    expect(order()).toEqual(["heading", "footer"])
    expect(toast).toHaveBeenCalledWith("Düğme bloğu silindi.", expect.anything())
    const [, options] = toast.mock.calls[0] as [string, { action: { onClick: () => void } }]
    options.action.onClick()
    await waitFor(() => {
      expect(order()).toEqual(["button", "heading", "footer"])
    })
    hit("Başlık").focus()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("button", { pressed: true })).toBeNull()
  })

  it("keeps the footer: no move, copy or delete, and Delete does nothing to it", async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(screen.getByRole("button", { name: "Düğme bloğunu çoğalt" }))
    expect(order()).toEqual(["heading", "button", "button", "footer"])
    expect(latest.blocks[2]).toMatchObject({ label: "Alışverişe başla" })
    const footer = screen.getByRole("toolbar", { name: "Alt bilgi bloğunun araçları" })
    expect(within(footer).queryAllByRole("button")).toHaveLength(0)
    hit("Alt bilgi").focus()
    await user.keyboard("{Delete}")
    expect(order()).toEqual(["heading", "button", "button", "footer"])
  })

  it.each([
    [true, true],
    [false, false],
  ])("offers the HTML block only with the setting on (%s)", async (on, shown) => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url === "/admin/platform-settings/email_design"
          ? {
              values: {
                color: null,
                font: "arial",
                show_logo: true,
                footer_text: null,
                allow_html_block: on,
              },
            }
          : {}
      )
    )
    const user = userEvent.setup()
    renderEditor()
    if (shown) {
      await user.click(await screen.findByRole("button", { name: "HTML (gelişmiş) ekle" }))
      expect(order()).toEqual(["heading", "button", "html", "footer"])
      expect(screen.getByLabelText(/HTML kodu/)).toHaveClass("font-mono")
    } else {
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/email_design")
      })
      expect(screen.queryByRole("button", { name: "HTML (gelişmiş) ekle" })).toBeNull()
    }
  })

  it("opens full screen with the subject, lets the selection go first on Escape, then closes", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    renderEditor(onSave)
    await user.click(screen.getByRole("button", { name: "Tam ekran" }))
    const whole = await screen.findByRole("dialog", { name: "E-posta düzenleyici" })
    expect(within(whole).getByText("Kış indirimi başladı")).toBeInTheDocument()
    await user.click(within(whole).getByRole("button", { name: "Başlık bloğu" }))
    await user.keyboard("{Escape}")
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(within(whole).queryByRole("button", { pressed: true })).toBeNull()
    await user.click(within(whole).getByRole("button", { name: "Kaydet" }))
    expect(onSave).toHaveBeenCalledOnce()
    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    await user.click(screen.getByRole("button", { name: "Tam ekran" }))
    await user.click(await screen.findByRole("button", { name: "Kapat" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
  })

  it("edits the selected block's words", async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(hit("Başlık"))
    const field = screen.getByLabelText("Başlık metni")
    await user.clear(field)
    expect(await screen.findAllByText("Başlık metnini yazın.")).not.toHaveLength(0)
    await user.type(field, "Yaz")
    await waitFor(() => {
      expect(latest.blocks[0]).toMatchObject({ text: "Yaz" })
    })
  })
})
