import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { actionOf } from "../api/read-action"
import type { ActionBlock } from "../api/types"
import { PATH, answer, block, done, fetchMock, renderCard, serve } from "./action-card.fixtures"

// The router's Link as a plain anchor, its address built as the router would
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    params,
    search,
    children,
    ...rest
  }: {
    to: string
    params?: { id: string }
    search?: Record<string, string>
    children?: ReactNode
  }) => (
    <a
      href={`${to.replace("$id", params?.id ?? "")}${search ? `?${new URLSearchParams(search).toString()}` : ""}`}
      {...rest}
    >
      {children}
    </a>
  ),
}))

const LONG =
  "https://ornek.com/kampanyalar/kis-indirimi-2026/tum-urunler?utm_source=menu&utm_medium=site"

/** The four newer kinds' cards (adr/0093 Ek 2026-12-06), in the server's words. */
const menuCard = (over: Partial<ActionBlock> = {}) =>
  block({
    kind: "menus.edit",
    title: "Menüyü düzenle",
    summary: "Ana menüye 2 bağlantı eklenecek. Dış bağlantı: ornek.com.",
    fields: [{ label: "Menü", value: "Ana menü · Üst menü" }],
    table: {
      columns: [
        { key: "link", label: "Bağlantı", format: "text" },
        { key: "target", label: "Hedef", format: "text" },
        { key: "before", label: "Önce", format: "text" },
        { key: "after", label: "Sonra", format: "text" },
        { key: "state", label: "Durum", format: "text" },
      ],
      rows: [
        {
          link: "Kampanyalar",
          target: `Dış adres: ornek.com · ${LONG}`,
          before: null,
          after: "1. sıra",
          state: "Eklenecek",
        },
        {
          link: "Bıçaklar",
          target: "Kategori: Bıçaklar",
          before: null,
          after: "2. sıra",
          state: "Eklenecek",
        },
      ],
      total_rows: 2,
    },
    counts: { targets: 2, changed: 2, unchanged: 0, skipped: 0 },
    warnings: [
      { code: "live_now", text: "Değişiklik vitrinde hemen görünür." },
      { code: "external_link", text: "Mağazanın dışına giden bir bağlantı ekleniyor." },
    ],
    body: `1. Kampanyalar → Dış adres: ${LONG}\n2. Bıçaklar → Kategori: Bıçaklar`,
    second_confirm: { text: "Bu bağlantı mağazanızın dışına gider: ornek.com. Onaylıyor musunuz?" },
    external_link: { host: "ornek.com" },
    ...over,
  })

const seoCard = (over: Partial<ActionBlock> = {}) =>
  block({
    kind: "seo.fill_missing",
    title: "Eksik SEO metinlerini doldur",
    summary: "12 kaydın boş SEO metinleri onaydan sonra yapay zekâ ile yazılacak. Ör. Çakı, Bıçak.",
    fields: [
      { label: "Kayıt türü", value: "Ürün" },
      { label: "Kayıt sayısı", value: "12" },
      { label: "Kredi (en çok)", value: "24" },
    ],
    table: {
      columns: [
        { key: "record", label: "Kayıt", format: "text" },
        { key: "fields", label: "Alanlar", format: "text" },
      ],
      rows: [{ record: "Çakı", fields: "Başlık, Açıklama" }],
      total_rows: 12,
    },
    counts: { targets: 12, changed: 12, unchanged: 0, skipped: 0 },
    warnings: [
      { code: "ai_credits", text: "Metinler onaydan sonra yazılır (en çok 24 kredi).", count: 24 },
    ],
    reversible: false,
    ...over,
  })

const written = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    record: `Ürün ${index + 1}`,
    field: "SEO başlığı",
    text: `Yazılan başlık ${index + 1}`,
  }))

const card = (name: string) => screen.getByRole("group", { name })

/** The body a POST went out with, as the server reads it. */
const sentBody = (path: string): unknown => {
  const call = fetchMock.mock.calls.find(([url]) => url === path)
  const init = call?.[1] as { body?: string } | undefined
  return init?.body === undefined ? undefined : JSON.parse(init.body)
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

describe("menus.edit", () => {
  it("draws the off-shop strip above, and every target whole, the external one marked", () => {
    renderCard(menuCard())
    const frame = within(card("Menüyü düzenle"))
    expect(frame.getByRole("note")).toHaveTextContent(
      "Dış bağlantı: ornek.com — mağazanızın dışına gider"
    )
    const table = frame.getByRole("table", { name: "Menüyü düzenle" })
    const outside = within(table).getByText(`Dış adres: ornek.com · ${LONG}`)
    expect(outside).toHaveClass("whitespace-normal", "text-warning-text")
    expect(within(table).getByText("Kategori: Bıçaklar")).not.toHaveClass("text-warning-text")
    // The menu's next state, named
    expect(frame.getByText("Menünün yeni hali")).toBeInTheDocument()
  })

  it("asks a second time with the full address, then sends the answer with the click", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/confirm`
        ? answer(200, { action: done({ ...menuCard(), status: "done" }), message: null })
        : undefined
    )
    renderCard(menuCard())
    await userEvent.click(within(card("Menüyü düzenle")).getByRole("button", { name: "Onayla" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(
      within(dialog).getByText(
        "Bu bağlantı mağazanızın dışına gider: ornek.com. Onaylıyor musunuz?"
      )
    ).toBeInTheDocument()
    expect(within(dialog).getByRole("list", { name: "Eklenecek dış adresler" })).toHaveTextContent(
      LONG
    )
    expect(fetchMock).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole("button", { name: "Evet, uygula" }))
    await waitFor(() => {
      expect(sentBody(`${PATH}/confirm`)).toEqual({ confirm_twice: true })
    })
  })

  it("a card asked once sends no second answer", async () => {
    serve((method) =>
      method === "POST" ? answer(200, { action: done(), message: null }) : undefined
    )
    renderCard(menuCard({ second_confirm: null, external_link: null, warnings: [] }))
    expect(screen.queryByRole("note")).toBeNull()
    await userEvent.click(within(card("Menüyü düzenle")).getByRole("button", { name: "Onayla" }))
    await waitFor(() => {
      expect(sentBody(`${PATH}/confirm`)).toEqual({})
    })
  })

  it("keeps the targets and opens the menu once it ran", () => {
    renderCard(
      menuCard({
        status: "done",
        result: { text: "Menü güncellendi.", changed: 2, failed: 0 },
        target: { type: "menu", id: "smenu_1" },
      })
    )
    const frame = within(card("Menüyü düzenle"))
    expect(frame.getByText(`Dış adres: ornek.com · ${LONG}`)).toBeInTheDocument()
    expect(frame.getByRole("link", { name: "Menüyü aç" })).toHaveAttribute(
      "href",
      "/storefront/menus?menu=smenu_1"
    )
  })

  it("asks the second question again on Şimdi uygula of a planned one, and sends its answer", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/run-now`
        ? answer(200, { action: done(), message: null })
        : undefined
    )
    const at = new Date(Date.now() + 86_400_000).toISOString()
    renderCard(
      menuCard({
        status: "scheduled",
        can_run_now: true,
        schedule: { run_at: at, revert_at: null, text: "Yarın 09:00'da uygulanacak" },
      })
    )
    await userEvent.click(
      within(card("Menüyü düzenle")).getByRole("button", { name: "Şimdi uygula" })
    )
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(/Onaylıyor musunuz\?$/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Evet, şimdi uygula" }))
    await waitFor(() => {
      expect(sentBody(`${PATH}/run-now`)).toEqual({ confirm_twice: true })
    })
  })
})

describe("seo.fill_missing", () => {
  it("shows the records, the example names and the credits as a plain line, not a warning", () => {
    renderCard(seoCard())
    const frame = within(card("Eksik SEO metinlerini doldur"))
    expect(frame.getByText(/Ör\. Çakı, Bıçak\./)).toBeInTheDocument()
    expect(frame.getByText("24")).toBeInTheDocument()
    const credits = frame.getByText("Metinler onaydan sonra yazılır (en çok 24 kredi).")
    expect(credits).not.toHaveClass("text-warning-text")
    expect(credits.querySelector(".lucide-coins")).not.toBeNull()
  })

  it("shows what it wrote: the first five, written and skipped, and the rest on demand", async () => {
    serve((method, url) =>
      method === "GET" && url.startsWith(`${PATH}/rows?part=result`)
        ? answer(200, {
            columns: [
              { key: "record", label: "Kayıt", format: "text" },
              { key: "field", label: "Alan", format: "text" },
              { key: "text", label: "Yazılan metin", format: "text" },
            ],
            rows: written(8),
            count: 8,
          })
        : undefined
    )
    renderCard(
      seoCard({
        status: "done",
        result: {
          text: "8 metin yazıldı; kalanlar kredi bittiği için atlandı.",
          changed: 8,
          failed: 4,
          lines: written(5),
          lines_total: 8,
        },
      })
    )
    const frame = within(card("Eksik SEO metinlerini doldur"))
    const lines = frame.getByRole("table", { name: "Yazılan metinler" })
    expect(within(lines).getAllByRole("row")).toHaveLength(6)
    expect(within(lines).getByText("Yazılan başlık 5")).toBeInTheDocument()
    expect(
      frame.getByText(/8 metin yazıldı\. 4 kayıt atlandı; nedeni yukarıdaki cümlede\./)
    ).toBeInTheDocument()
    await userEvent.click(frame.getByRole("button", { name: "Tümünü gör (8)" }))
    const dialog = await screen.findByRole("dialog")
    expect(await within(dialog).findByText("Yazılan başlık 8")).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
      `${PATH}/rows?part=result&offset=0&limit=50`
    )
  })

  it("names the subscription screen when the package's AI operations ran out", () => {
    renderCard(
      seoCard({
        status: "failed",
        error: {
          code: "ai.action_ai_quota",
          message: "Paketinizin bu ayki yapay zekâ işlem hakkı doldu; hiçbir metin yazılmadı.",
        },
      })
    )
    const frame = within(card("Eksik SEO metinlerini doldur"))
    expect(
      frame.getByText("Paketinizin bu ayki yapay zekâ işlem hakkı doldu; hiçbir metin yazılmadı.")
    ).toBeInTheDocument()
    expect(frame.getByRole("button", { name: /Abonelik/ })).toBeInTheDocument()
  })
})

describe("campaigns.create_draft", () => {
  it("summarises the draft, says it was not sent, and opens it once made", () => {
    renderCard(
      block({
        kind: "campaigns.create_draft",
        title: "Kampanya taslağı",
        status: "done",
        summary: "E-posta kampanya taslağı hazırlandı.",
        fields: [
          { label: "Kanal", value: "E-posta" },
          { label: "Ad", value: "Kış indirimi" },
          { label: "Konu", value: "Kışa özel %20" },
          { label: "Önizleme metni", value: "Bu hafta sonuna kadar" },
          { label: "Kitle", value: "Seçilmedi" },
          { label: "Durum", value: "Taslak" },
        ],
        table: null,
        warnings: [
          { code: "never_sent", text: "Taslak gönderilmez; göndermeyi siz başlatırsınız." },
          { code: "no_audience", text: "Kitle seçilmedi." },
        ],
        body: "Merhaba,\nKışa özel indirim başladı.",
        result: { text: "Taslak oluşturuldu.", changed: 1, failed: 0 },
        target: { type: "campaign", id: "bm_01" },
      })
    )
    const frame = within(card("Kampanya taslağı"))
    expect(frame.getByText("Kış indirimi")).toBeInTheDocument()
    expect(frame.getByText("Seçilmedi")).toBeInTheDocument()
    expect(frame.getByText("Taslak gönderilmez; göndermeyi siz başlatırsınız.")).toBeInTheDocument()
    expect(frame.getByText("Mesaj önizlemesi")).toBeInTheDocument()
    expect(frame.getByRole("link", { name: "Taslağı aç" })).toHaveAttribute(
      "href",
      "/bulk-messages/bm_01"
    )
  })
})

describe("content.update_draft", () => {
  it("shows before and after, whole, and opens the draft", () => {
    renderCard(
      block({
        kind: "content.update_draft",
        title: "Taslak sayfayı düzenle",
        status: "done",
        summary: "Taslak sayfanın başlığı ve özeti değişti.",
        fields: [{ label: "Sayfa", value: "Hakkımızda" }],
        table: {
          columns: [
            { key: "field", label: "Alan", format: "text" },
            { key: "before", label: "Önce", format: "text" },
            { key: "after", label: "Sonra", format: "text" },
          ],
          rows: [{ field: "Başlık", before: "Hakkımızda", after: "Biz kimiz" }],
          total_rows: 1,
        },
        counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
        warnings: [{ code: "address_kept", text: "Sayfanın adresi değişmez." }],
        result: { text: "Taslak güncellendi.", changed: 1, failed: 0 },
        target: { type: "content", id: "cent_01" },
      })
    )
    const frame = within(card("Taslak sayfayı düzenle"))
    expect(frame.getByText("Biz kimiz").closest("td")).toHaveClass(
      "whitespace-normal",
      "font-semibold"
    )
    expect(frame.getByText("Hakkımızda", { selector: "td" })).toHaveClass("line-through")
    expect(frame.getByRole("link", { name: "Taslağı aç" })).toHaveAttribute(
      "href",
      "/content/cent_01"
    )
  })
})

describe("a kind the panel does not know yet", () => {
  it("is drawn with the general parts and its buttons, not dropped", () => {
    const read = actionOf({
      ...block(),
      kind: "products.bulk_archive",
      title: "Toplu arşiv",
      unknown_field: { x: 1 },
    })
    if (read === null) {
      throw new Error("dropped")
    }
    renderCard(read)
    const frame = within(card("Toplu arşiv"))
    expect(frame.getByText("6 ürünün fiyatı %10 artacak.")).toBeInTheDocument()
    expect(frame.getByRole("button", { name: "Onayla" })).toBeEnabled()
    expect(frame.queryByRole("note")).toBeNull()
  })
})
