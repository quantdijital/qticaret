import { QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { clientWith } from "@/features/bulk-messages/bulk-messages.fixtures"
import { DesignEditor } from "./design-editor"
import type { EmailDesign } from "./model"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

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

function Harness() {
  const [value, setValue] = useState(START)
  return (
    <DesignEditor
      value={value}
      onChange={(next) => {
        latest = next
        setValue(next)
      }}
    />
  )
}

function renderEditor() {
  render(
    <QueryClientProvider client={clientWith()}>
      <Harness />
    </QueryClientProvider>
  )
  return screen.getByRole("list", { name: "Bloklar" })
}

const rows = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((row) => row.getAttribute("data-block-row"))

describe("DesignEditor (docs/27 M3)", () => {
  beforeEach(() => {
    latest = START
    fetchMock.mockReset()
  })

  it("adds a block under the selected one and selects it", async () => {
    const user = userEvent.setup()
    const list = renderEditor()
    await user.click(screen.getByRole("button", { name: "Blok ekle" }))
    await user.click(await screen.findByRole("menuitem", { name: "Ayırıcı çizgi" }))
    expect(rows(list)).toEqual(["heading", "divider", "button", "footer"])
    expect(screen.getByText("İnce bir çizgi; ayarı yok.")).toBeInTheDocument()
  })

  it("moves a block with the keyboard and keeps the footer last", async () => {
    const user = userEvent.setup()
    const list = renderEditor()
    const down = screen.getByRole("button", { name: "Başlık bloğunu aşağı taşı" })
    down.focus()
    await user.keyboard("{Enter}")
    expect(rows(list)).toEqual(["button", "heading", "footer"])
    // The heading now sits right above the footer: it goes no further
    expect(screen.getByRole("button", { name: "Başlık bloğunu aşağı taşı" })).toBeDisabled()
    screen.getByRole("button", { name: "Başlık bloğunu yukarı taşı" }).focus()
    await user.keyboard(" ")
    expect(rows(list)).toEqual(["heading", "button", "footer"])
  })

  it("duplicates and deletes blocks; the footer has neither", async () => {
    const user = userEvent.setup()
    const list = renderEditor()
    await user.click(screen.getByRole("button", { name: "Düğme bloğunu çoğalt" }))
    expect(rows(list)).toEqual(["heading", "button", "button", "footer"])
    expect(latest.blocks[2]).toMatchObject({ label: "Alışverişe başla" })
    await user.click(screen.getByRole("button", { name: "Başlık bloğunu sil" }))
    expect(rows(list)).toEqual(["button", "button", "footer"])
    expect(screen.queryByRole("button", { name: "Alt bilgi bloğunu sil" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Alt bilgi bloğunu aşağı taşı" })).toBeNull()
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
    const list = renderEditor()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/email_design")
    })
    await user.click(screen.getByRole("button", { name: "Blok ekle" }))
    await screen.findByRole("menuitem", { name: "Ayırıcı çizgi" })
    const item = screen.queryByRole("menuitem", { name: "HTML (gelişmiş)" })
    expect(item !== null).toBe(shown)
    if (item) {
      await user.click(item)
      expect(rows(list)).toEqual(["heading", "html", "button", "footer"])
      expect(screen.getByLabelText(/HTML kodu/)).toHaveClass("font-mono")
    }
  })

  it("edits the selected block's words", async () => {
    const user = userEvent.setup()
    renderEditor()
    const field = screen.getByLabelText("Başlık metni")
    await user.clear(field)
    expect(await screen.findByText("Başlık metnini yazın.")).toBeInTheDocument()
    await user.type(field, "Yaz")
    await waitFor(() => {
      expect(latest.blocks[0]).toMatchObject({ text: "Yaz" })
    })
  })
})
