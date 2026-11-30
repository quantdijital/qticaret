import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { JSONContent } from "@tiptap/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { renderEditor, savesOf } from "./bulk-editor.fixtures"

const fetchMock = vi.hoisted(() => vi.fn())
const saveMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" }),
}))
// ProseMirror cannot lay out in jsdom: a text area stands in
vi.mock("@/features/content/editor/rich-editor", () => ({
  RichEditor: ({
    value,
    onChange,
    label,
  }: {
    value: JSONContent
    onChange: (doc: JSONContent) => void
    label: string
  }) => (
    <textarea
      aria-label={label}
      value={value.content?.[0]?.content?.[0]?.text ?? ""}
      onChange={(event) => {
        onChange({
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: event.target.value }] }],
        })
      }}
    />
  ),
}))

const mocks = { fetch: fetchMock, save: saveMock }

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

const TRANSLATED = {
  status: "drafted",
  translation: {
    subject: "{ad}, winter sale is on",
    preheader: "20% off",
    body: doc("Hello {ad}"),
  },
  problems: [],
}

describe("the e-mail's languages (docs/27 M3)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    saveMock.mockReset()
    toast.error.mockReset()
    toast.success.mockReset()
    vi.stubGlobal("fetch", saveMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows no language switch while the shop sells in Turkish alone", async () => {
    const user = userEvent.setup()
    renderEditor(mocks)
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    expect(await screen.findByLabelText(/Önizleme satırı/)).toBeInTheDocument()
    expect(screen.queryByRole("radio", { name: "English" })).not.toBeInTheDocument()
    expect(screen.queryByText("Kendi dilinde metin olmayan alıcıya")).not.toBeInTheDocument()
  })

  it("drafts the English by AI from the Turkish and saves it once a person does", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, { locales: ["en"], translated: TRANSLATED })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))

    // The English starts empty: the Turkish is not copied into it
    expect(screen.getByLabelText(/Konu/)).toHaveValue("")
    await user.click(screen.getByRole("button", { name: "Yapay zekâyla çevir" }))

    await waitFor(() => {
      expect(screen.getByLabelText(/Konu/)).toHaveValue("{ad}, winter sale is on")
    })
    expect(fetchMock).toHaveBeenCalledWith("/admin/bulk-messages/bm_1/translate", {
      method: "POST",
      body: {
        locale: "en",
        subject: "{ad}, kış indirimi başladı",
        preheader: "Seçili ürünlerde %20",
        body: doc("Merhaba {ad}"),
      },
    })
    expect(toast.success).toHaveBeenCalledWith(
      "İngilizce taslak hazır. Gözden geçirip kaydedin; kaydedilmeden gönderilmez."
    )
    // Nothing is stored until Save
    expect(savesOf(saveMock)).toHaveLength(0)

    await user.click(screen.getByRole("radio", { name: /Türkçesini gönder/ }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(savesOf(saveMock)).toHaveLength(1)
    })
    expect(savesOf(saveMock)[0]?.body).toMatchObject({
      subject: "{ad}, kış indirimi başladı",
      translations: {
        en: { subject: "{ad}, winter sale is on", preheader: "20% off", body: doc("Hello {ad}") },
      },
      untranslated: "source",
    })
  })

  it("keeps the fields empty when the AI refuses", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, {
      locales: ["en"],
      translated: { status: "refused", translation: null, problems: ["gate"] },
    })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))
    await user.click(screen.getByRole("button", { name: "Yapay zekâyla çevir" }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Yapay zekâ bu metni çevirmedi. İngilizcesini elle yazabilirsiniz."
      )
    })
    expect(screen.getByLabelText(/Konu/)).toHaveValue("")
  })
})
