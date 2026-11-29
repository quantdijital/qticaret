import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { STAFF_KEY } from "@/features/auth/api/staff"
import type { LegalTranslation } from "@/features/legal/api"
import { LegalTranslationTab } from "./legal-translation-tab"

const fetchMock = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@qticaret/admin-ui/patterns/leave-guard", () => ({ LeaveGuard: () => null }))
vi.mock("@/features/content/editor/rich-editor", () => ({
  RichEditor: ({ label }: { label: string }) => <div aria-label={label} />,
}))

const body = { type: "doc", content: [{ type: "paragraph" }] }
const PATH = "/admin/legal-documents/distance_sales/translations/en"
const source = {
  id: "ldoc_3",
  version: 3,
  title: "Mesafeli Satış Sözleşmesi",
  published_at: "2026-11-01T10:00:00Z",
}

const base: LegalTranslation = {
  kind: "distance_sales",
  locale: "en",
  source,
  translation: null,
  previous: null,
  has_starter: true,
}

function serve(translation: LegalTranslation) {
  fetchMock.mockImplementation((path: string, init?: { method?: string }) => {
    if (path.endsWith("/starter")) {
      return Promise.resolve({
        starter: { title: "Distance Sales Agreement", body },
        tokens: ["alıcı_adı"],
      })
    }
    if (init?.method === "POST") {
      return Promise.resolve({ translation: { id: "ldoc_en" } })
    }
    return Promise.resolve({ translation })
  })
}

function renderTab(can = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(STAFF_KEY, {
    user_id: "user_1",
    role: can ? "owner" : "operations",
    can: { legalTexts: can },
    mfa: { available: true, required: false, enabled: true, passed: true },
  })
  render(
    <QueryClientProvider client={client}>
      <LegalTranslationTab kind="distance_sales" locale="en" />
    </QueryClientProvider>
  )
}

const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as { method?: string } | undefined)?.method)

describe("LegalTranslationTab", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.clearAllMocks()
  })

  it("asks for the Turkish text first while none is published", async () => {
    serve({ ...base, source: null })
    renderTab()

    expect(await screen.findByText("Önce Türkçe metni yayımlayın")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /başlangıç metnini yükle/ })).toBeNull()
  })

  it("starts from the platform's DRAFT starter, kept a draft, with the lawyer notice", async () => {
    const user = userEvent.setup()
    serve(base)
    renderTab()

    expect(await screen.findByText("TASLAK: avukat kontrolü gerekir")).toBeTruthy()
    await user.click(
      screen.getByRole("button", { name: "İngilizce başlangıç metnini yükle (TASLAK)" })
    )

    await vi.waitFor(() => {
      expect(posts()).toEqual([
        [
          PATH,
          {
            method: "POST",
            body: { title: "Distance Sales Agreement", body, translation_status: "draft" },
          },
        ],
      ])
    })
  })

  it("offers the previous version's translation, and a blank text with an English title", async () => {
    const user = userEvent.setup()
    serve({ ...base, has_starter: false, previous: { version: 2, title: "Old", body } })
    renderTab()

    expect(await screen.findByRole("button", { name: "Önceki sürümün çevirisini kopyala (v2)" }))
    expect(screen.queryByRole("button", { name: /başlangıç metnini yükle/ })).toBeNull()
    await user.click(screen.getByRole("button", { name: "Boş başla" }))

    await vi.waitFor(() => {
      expect(posts()[0]?.[1]).toMatchObject({
        body: { title: "Distance Sales Agreement", translation_status: "draft" },
      })
    })
  })

  it("approves a draft from the notice after asking", async () => {
    const user = userEvent.setup()
    serve({
      ...base,
      translation: {
        id: "ldoc_en",
        version: 3,
        title: "Distance Sales Agreement",
        body,
        translation_status: "draft",
        updated_at: "2026-11-02T10:00:00Z",
        approved_at: null,
      },
    })
    renderTab()

    expect(await screen.findByText("Taslak")).toBeTruthy()
    expect(screen.getByPlaceholderText("Örn. Distance Sales Agreement")).toBeTruthy()
    // Nothing typed: nothing to drop
    expect(screen.getByRole("button", { name: "Vazgeç" }).hasAttribute("disabled")).toBe(true)
    await user.click(screen.getByRole("button", { name: "Onayla" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(/Türkçe v3 metninin çevirisi/)).toBeTruthy()
    await user.click(within(dialog).getByRole("button", { name: "Onayla" }))

    await vi.waitFor(() => {
      expect(posts()).toEqual([
        [PATH, { method: "POST", body: { title: "Distance Sales Agreement", body } }],
      ])
    })
    expect(toast.success).toHaveBeenCalledWith("İngilizce metin onaylandı.")
  })

  it("shows an approved text without the notice, and the editor's typing dropped by Vazgeç", async () => {
    const user = userEvent.setup()
    serve({
      ...base,
      translation: {
        id: "ldoc_en",
        version: 3,
        title: "Distance Sales Agreement",
        body,
        translation_status: "approved",
        updated_at: "2026-11-02T10:00:00Z",
        approved_at: "2026-11-02T10:00:00Z",
      },
    })
    renderTab()

    expect(await screen.findByText("Onaylı")).toBeTruthy()
    expect(screen.queryByText("TASLAK: avukat kontrolü gerekir")).toBeNull()
    const title = screen.getByLabelText("Başlık")
    await user.type(title, " (EN)")
    await user.click(screen.getByRole("button", { name: "Vazgeç" }))

    expect((title as HTMLInputElement).value).toBe("Distance Sales Agreement")
    expect(posts()).toEqual([])
  })

  it("only reads for someone not allowed to edit legal texts", async () => {
    serve(base)
    renderTab(false)

    expect(await screen.findByText(/Yasal metinleri düzenleme yetkisi olan biri/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Boş başla" })).toBeNull()
  })
})
