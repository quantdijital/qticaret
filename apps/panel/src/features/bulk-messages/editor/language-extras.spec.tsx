import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { JSONContent } from "@tiptap/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { campaign } from "@/features/bulk-messages/bulk-messages.fixtures"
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

const OPT_OUT = "Ret için RET yazıp 4609'a gönderin"

describe("the campaign's languages, the rest (docs/27 M3)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    saveMock.mockReset()
    vi.stubGlobal("fetch", saveMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("starts the English body from the Turkish, saved only when a person saves", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, { locales: ["en"] })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    // The Turkish tab has nothing to copy from
    expect(screen.queryByRole("button", { name: "Türkçeden kopyala" })).not.toBeInTheDocument()
    await user.click(await screen.findByRole("radio", { name: "English" }))
    expect(screen.getByLabelText("E-posta metni")).toHaveValue("")

    await user.click(screen.getByRole("button", { name: "Türkçeden kopyala" }))
    await waitFor(() => {
      expect(screen.getByLabelText("E-posta metni")).toHaveValue("Merhaba {ad}")
    })
    // A body is there now: no second copy over it
    expect(screen.queryByRole("button", { name: "Türkçeden kopyala" })).not.toBeInTheDocument()
    expect(savesOf(saveMock)).toHaveLength(0)

    await user.type(screen.getByLabelText(/Konu/), "Winter sale")
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(savesOf(saveMock)).toHaveLength(1)
    })
    expect(savesOf(saveMock)[0]?.body).toMatchObject({
      body: doc("Merhaba {ad}"),
      translations: { en: { subject: "Winter sale", body: doc("Merhaba {ad}") } },
    })
  })

  it("sends the test in the language the content tab shows", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, {
      locales: ["en"],
      stored: campaign({
        translations: { en: { subject: "Winter sale", preheader: null, body: doc("Hello") } },
      }),
    })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))
    await user.click(screen.getByRole("tab", { name: "Deneme ve gönderim" }))
    expect(
      screen.getByText("Deneme, açık dil sekmesindeki İngilizce metinle gider.")
    ).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Bana gönder" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/bulk-messages/bm_1/test-send", {
        method: "POST",
        body: { locale: "en" },
      })
    })
  })

  it("holds the English test back while the English is not whole", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, { locales: ["en"] })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))
    await user.click(screen.getByRole("tab", { name: "Deneme ve gönderim" }))
    expect(screen.getByRole("button", { name: "Bana gönder" })).toBeDisabled()
  })

  it("writes the text in English, its end the Turkish line until an English one is set", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, {
      locales: ["en"],
      stored: campaign({ channel: "sms", subject: null, body: null, sms_text: "Kış indirimi" }),
    })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))
    expect(await screen.findByLabelText(/SMS metni/)).toHaveValue("")
    expect(screen.getByText(`Bıçakçı. ${OPT_OUT}`)).toBeInTheDocument()
    expect(
      screen.getByText(
        "İngilizce ret metni girilmemiş; İngilizce SMS'in sonuna Türkçe ret metni eklenir."
      )
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText(/SMS metni/), "Winter sale is on")
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(savesOf(saveMock)).toHaveLength(1)
    })
    expect(savesOf(saveMock)[0]?.body).toMatchObject({
      sms_text: "Kış indirimi",
      translations: { en: { sms: "Winter sale is on" } },
    })
  })

  it("ends an English text with the English line once the shop wrote one", async () => {
    const user = userEvent.setup()
    renderEditor(mocks, {
      locales: ["en"],
      optOutEn: "Text STOP to 4609 to opt out",
      stored: campaign({ channel: "sms", subject: null, body: null, sms_text: "Kış indirimi" }),
    })
    await user.click(await screen.findByRole("tab", { name: "İçerik" }))
    await user.click(await screen.findByRole("radio", { name: "English" }))
    expect(await screen.findByText("Bıçakçı. Text STOP to 4609 to opt out")).toBeInTheDocument()
  })
})
