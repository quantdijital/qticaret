import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { ScanError } from "./barcode"
import type * as Barcode from "./barcode"
import { SearchWithScan } from "./search-with-scan"

const env = vi.hoisted(() => ({ native: false }))
const scan = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }))

vi.mock("./platform", () => ({ isNativeApp: () => env.native, nativePlatform: () => "ios" }))
vi.mock("./barcode", async (importOriginal) => ({
  ...(await importOriginal<typeof Barcode>()),
  scanBarcode: scan,
  openAppSettings: vi.fn(),
}))
vi.mock("sonner", () => ({ toast }))

/** A list page's search, as the product and stock lists hold it. */
function ListSearch() {
  const [q, setQ] = useState("")
  return (
    <SearchWithScan onScan={setQ}>
      <SearchInput value={q} placeholder="Ürün ara" onChange={setQ} />
    </SearchWithScan>
  )
}

describe("SearchWithScan", () => {
  beforeEach(() => {
    env.native = true
    scan.mockReset()
    toast.error.mockReset()
    toast.info.mockReset()
  })

  it("is the search box alone in a browser", () => {
    env.native = false
    render(<ListSearch />)
    expect(screen.getByRole("searchbox", { name: "Ürün ara" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Barkod tara" })).not.toBeInTheDocument()
  })

  it("fills the search with the scanned code in the app", async () => {
    scan.mockResolvedValue("8690000000017")
    render(<ListSearch />)
    await userEvent.click(screen.getByRole("button", { name: "Barkod tara" }))
    expect(await screen.findByDisplayValue("8690000000017")).toBeInTheDocument()
    expect(scan).toHaveBeenCalledWith({
      cancel: "Vazgeç",
      torch: "Fener",
      hint: "Barkodu çerçevenin içine getirin.",
    })
  })

  it("leaves the search as it was when the scanner is closed", async () => {
    scan.mockResolvedValue(null)
    render(<ListSearch />)
    await userEvent.click(screen.getByRole("button", { name: "Barkod tara" }))
    expect(screen.getByRole("searchbox", { name: "Ürün ara" })).toHaveValue("")
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("says how to allow the camera after a refusal", async () => {
    scan.mockRejectedValue(new ScanError("permission"))
    render(<ListSearch />)
    await userEvent.click(screen.getByRole("button", { name: "Barkod tara" }))
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("kamera izni"),
      expect.objectContaining({
        action: expect.objectContaining({ label: "Ayarları aç" }) as unknown,
      })
    )
  })

  it("says Google's scanner is on its way on a first Android scan", async () => {
    scan.mockRejectedValue(new ScanError("installing"))
    render(<ListSearch />)
    await userEvent.click(screen.getByRole("button", { name: "Barkod tara" }))
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("ilk kez kuruluyor"))
  })
})
