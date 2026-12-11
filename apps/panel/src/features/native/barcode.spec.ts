import { beforeEach, describe, expect, it, vi } from "vitest"
import { ScanError, openAppSettings, scanBarcode, upcAOf } from "./barcode"

const env = vi.hoisted(() => ({
  native: false,
  platform: "ios",
  loaded: false,
}))

/** ML Kit, on Android only */
const scanner = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  isGoogleBarcodeScannerModuleAvailable: vi.fn(),
  installGoogleBarcodeScannerModule: vi.fn(),
  scan: vi.fn(),
  openSettings: vi.fn(),
}))

/** The app's own iPhone plugin */
const camera = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  scan: vi.fn(),
  openSettings: vi.fn(),
}))
const registerPlugin = vi.hoisted(() => vi.fn())

vi.mock("@capacitor/core", () => ({ registerPlugin }))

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

/** How Capacitor rejects a native call: an Error with the plugin's code. */
const rejection = (message: string, code: string) => Object.assign(new Error(message), { code })

beforeEach(() => {
  env.native = true
  env.platform = "ios"
  for (const mock of [...Object.values(scanner), ...Object.values(camera)]) {
    mock.mockReset()
  }
  registerPlugin.mockReturnValue(camera)
  scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: true })
  scanner.scan.mockResolvedValue({
    barcodes: [{ rawValue: " 8690000000017 ", displayValue: "" }],
  })
  camera.checkPermissions.mockResolvedValue({ camera: "granted" })
  camera.scan.mockResolvedValue({ code: " 8690000000017 ", format: "ean13" })
})

describe("scanBarcode in a browser", () => {
  it("does nothing and never loads a plugin", async () => {
    env.native = false
    env.loaded = false
    await expect(scanBarcode()).resolves.toBeNull()
    expect(env.loaded).toBe(false)
    expect(camera.scan).not.toHaveBeenCalled()
  })
})

describe("scanBarcode on iPhone", () => {
  it("scans with the app's own plugin, never ML Kit", async () => {
    env.loaded = false
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(registerPlugin).toHaveBeenCalledWith("CameraBarcode")
    expect(env.loaded).toBe(false)
  })

  it("hands the scanner its texts", async () => {
    await scanBarcode({ cancel: "Vazgeç", torch: "Fener", hint: "Barkodu çerçeveye getirin." })
    expect(camera.scan).toHaveBeenCalledWith({
      cancelText: "Vazgeç",
      torchText: "Fener",
      hintText: "Barkodu çerçeveye getirin.",
    })
  })

  it("asks for the camera once and scans when allowed", async () => {
    camera.checkPermissions.mockResolvedValue({ camera: "prompt" })
    camera.requestPermissions.mockResolvedValue({ camera: "granted" })
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(camera.requestPermissions).toHaveBeenCalledOnce()
  })

  it("says the camera is not allowed when the prompt is refused", async () => {
    camera.checkPermissions.mockResolvedValue({ camera: "prompt" })
    camera.requestPermissions.mockResolvedValue({ camera: "denied" })
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "permission" })
    expect(camera.scan).not.toHaveBeenCalled()
  })

  it("says the camera is not allowed after a refusal, without asking again", async () => {
    camera.checkPermissions.mockResolvedValue({ camera: "denied" })
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "permission" })
    expect(camera.requestPermissions).not.toHaveBeenCalled()
    expect(camera.scan).not.toHaveBeenCalled()
  })

  it("treats a closed scanner as no code", async () => {
    camera.scan.mockRejectedValue(rejection("scan canceled.", "CANCELED"))
    await expect(scanBarcode()).resolves.toBeNull()
  })

  it("reports a phone without a camera (the simulator) as a failed scan", async () => {
    camera.scan.mockRejectedValue(rejection("This device has no camera", "UNAVAILABLE"))
    const failure = await scanBarcode().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ScanError)
    expect(failure).toMatchObject({ reason: "failed" })
  })

  it("reports a camera turned off meanwhile as not allowed", async () => {
    camera.scan.mockRejectedValue(rejection("Camera access is not allowed", "PERMISSION"))
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "permission" })
  })

  it("gives a UPC-A's 12 digits, as Android does", async () => {
    camera.scan.mockResolvedValue({ code: "0012345678905", format: "ean13" })
    await expect(scanBarcode()).resolves.toBe("012345678905")
  })

  it("returns null when nothing readable came back", async () => {
    camera.scan.mockResolvedValue({ code: "  ", format: "qr" })
    await expect(scanBarcode()).resolves.toBeNull()
  })

  it("opens the app's Settings page through its own plugin", async () => {
    camera.openSettings.mockResolvedValue(undefined)
    await openAppSettings()
    expect(camera.openSettings).toHaveBeenCalledOnce()
    expect(scanner.openSettings).not.toHaveBeenCalled()
  })
})

describe("scanBarcode on Android", () => {
  beforeEach(() => {
    env.platform = "android"
  })

  it("returns the scanned code, trimmed, from Google's scanner", async () => {
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(scanner.scan).toHaveBeenCalledWith({
      formats: expect.arrayContaining(["Ean13", "Ean8", "Code128"]) as unknown,
    })
    expect(camera.scan).not.toHaveBeenCalled()
  })

  it("starts Google's scanner download when it is missing", async () => {
    scanner.isGoogleBarcodeScannerModuleAvailable.mockResolvedValue({ available: false })
    scanner.installGoogleBarcodeScannerModule.mockResolvedValue(undefined)
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "installing" })
    expect(scanner.installGoogleBarcodeScannerModule).toHaveBeenCalledOnce()
  })

  it("scans without the camera permission", async () => {
    await expect(scanBarcode()).resolves.toBe("8690000000017")
    expect(scanner.checkPermissions).not.toHaveBeenCalled()
    expect(camera.checkPermissions).not.toHaveBeenCalled()
  })

  it("treats a closed scanner as no code", async () => {
    scanner.scan.mockRejectedValue(new Error("scan canceled."))
    await expect(scanBarcode()).resolves.toBeNull()
  })

  it("reports any other scanner failure", async () => {
    scanner.scan.mockRejectedValue(new Error("camera unavailable"))
    await expect(scanBarcode()).rejects.toMatchObject({ reason: "failed" })
  })

  it("returns null when nothing readable came back", async () => {
    scanner.scan.mockResolvedValue({ barcodes: [] })
    await expect(scanBarcode()).resolves.toBeNull()
  })

  it("opens the app's Settings page through ML Kit", async () => {
    scanner.openSettings.mockResolvedValue(undefined)
    await openAppSettings()
    expect(scanner.openSettings).toHaveBeenCalledOnce()
  })
})

describe("upcAOf", () => {
  it("keeps an EAN-13 that is not a UPC-A, and every other format, as read", () => {
    expect(upcAOf("8690000000017", "ean13")).toBe("8690000000017")
    expect(upcAOf("0012345678905", "code128")).toBe("0012345678905")
    expect(upcAOf("01234565", "ean8")).toBe("01234565")
  })
})
