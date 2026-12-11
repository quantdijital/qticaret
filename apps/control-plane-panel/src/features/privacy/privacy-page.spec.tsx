import { render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { PrivacyPage } from "./privacy-page"

describe("PrivacyPage (the app stores' privacy URL)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the whole notice without asking anything of a server", () => {
    const fetcher = vi.fn()
    vi.stubGlobal("fetch", fetcher)
    render(<PrivacyPage />)

    expect(screen.getByRole("heading", { level: 1, name: "Gizlilik ve KVKK" })).toBeVisible()
    expect(screen.getByText("Son güncelleme: 11 Aralık 2026")).toBeVisible()
    for (const title of [
      "1. Kapsam",
      "2. İşlediğimiz veriler ve amaçları",
      "3. Toplamadıklarımız",
      "4. Aktarım",
      "5. Saklama süreleri",
      "6. Haklarınız ve başvuru",
      "7. Hesap silme",
      "8. Değişiklikler",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeVisible()
    }
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("names the controller with a way to reach them", () => {
    render(<PrivacyPage />)

    const controller = screen.getByRole("region", { name: "Veri sorumlusu" })
    expect(within(controller).getByText("Quant Dijital")).toBeVisible()
    expect(within(controller).getByRole("link", { name: "info@quantdijital.com" })).toHaveAttribute(
      "href",
      "mailto:info@quantdijital.com"
    )
    expect(within(controller).getByRole("link", { name: "+90 534 307 13 50" })).toHaveAttribute(
      "href",
      "tel:+905343071350"
    )
  })

  it("lists every KVKK art. 11 right and leads back to the sign-in page", () => {
    render(<PrivacyPage />)

    const rights = screen.getByRole("region", { name: "6. Haklarınız ve başvuru" })
    expect(within(rights).getAllByRole("listitem")).toHaveLength(8)
    expect(screen.getByRole("link", { name: "Mağaza paneline giriş" })).toHaveAttribute(
      "href",
      "/shop-entry"
    )
  })
})
