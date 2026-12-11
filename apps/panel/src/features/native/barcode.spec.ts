import { beforeEach, describe, expect, it, vi } from "vitest"
import { ScanError, scanBarcode } from "./barcode"

const env = vi.hoisted(() => ({
  native: false,
  platform: "ios",
  loaded: false,
}))

const scanner = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  isGoogleBarcodeScannerModuleAvailable: vi.fn(),
  installGoogleBarcodeScannerModule: vi.fn(),
  scan: vi.fn(),
  openSettings: vi.fn(),
}))

vi.mock("./platform", () => ({
  isNativeApp: () => env.native,
  nativePlatform: () => env.platform,
}))

vi.mock("@capacitor-mlkit/barcode-scanning", () => {
  // Evaluated only when the code imports the plugin
  env.loaded = true
  return {
    BarcodeScanner: scanner,
    BarcodeFormat: new Proxy({}, { get: (_target, name) => String(name) }),
  }
})

describe("scanBarcode", () => {
  beforeEach(() => {
    env.native = true
    env.platform = "ios"
    for (const mock of Object.values(scanner)) {
      mock.mockReset()
    }
    scanner.checkPermissions.mockResolvedValue({ camera: "granted" })
    scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: true })
    scanner.scan.mockResolvedValue({
      barcodes: [{ rawValue: " 8690000000017 ", displayValue: "" }],
    })
  })

  it("does nothing in a browser and never loads the plugin", async () => {
    env.native = false
    env.loaded = false
    await expect(scanBarcode()).resolves.toBeNull()
    expect(env.loaded).toBe(false)
    expect(scanner.scan).not.toHaveBeenCalled()
  })

  it("returns the scanned code, trimmed", async () => {
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(scanner.scan).toHaveBeenCalledWith({
      formats: expect.arrayContaining(["Ean13", "Ean8", "Code128"]) as unknown,
    })
  })

  it("asks for the camera once on iPhone and scans when allowed", async () => {
    scanner.checkPermissions.mockResolvedValue({ camera: "prompt" })
    scanner.requestPermissions.mockResolvedValue({ camera: "granted" })
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(scanner.requestPermissions).toHaveBeenCalledOnce()
  })

  it("says the camera is not allowed after a refusal, without asking again", async () => {
    scanner.checkPermissions.mockResolvedValue({ camera: "denied" })
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "permission" })
    expect(scanner.requestPermissions).not.toHaveBeenCalled()
    expect(scanner.scan).not.toHaveBeenCalled()
  })

  it("treats a closed scanner as no code", async () => {
    scanner.scan.mockRejectedValue(new Error("scan canceled."))
    await expect(scanBarcode()).resolves.toBeNull()
  })

  it("reports any other scanner failure", async () => {
    scanner.scan.mockRejectedValue(new Error("camera unavailable"))
    const failure = await scanBarcode().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ScanError)
    expect(failure).toMatchObject({ reason: "failed" })
  })

  it("starts Google's scanner download on Android when it is missing", async () => {
    env.platform = "android"
    scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: false })
    scanner.installGoogleBarcodeScannerModule.mockResolvedValue(undefined)
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "installing" })
    expect(scanner.installGoogleBarcodeScannerModule).toHaveBeenCalledOnce()
    expect(scanner.checkPermissions).not.toHaveBeenCalled()
  })

  it("scans on Android without the camera permission", async () => {
    env.platform = "android"
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(scanner.checkPermissions).not.toHaveBeenCalled()
  })

  it("returns null when nothing readable came back", async () => {
    scanner.scan.mockResolvedValue({ barcodes: [] })
    await expect(scanBarcode()).resolves.toBeNull()
  })
})
