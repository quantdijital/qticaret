// Types only: the plugin itself is loaded with import() in the app
import type * as Mlkit from "@capacitor-mlkit/barcode-scanning"
import { holdAppLock } from "./app-lock-store"
import { isNativeApp, nativePlatform } from "./platform"

/**
 * Reading a product's barcode with the phone's camera (adr/0094 §9), in
 * the store app only: Google's ready-made scanner on Android (no camera
 * permission of ours), ML Kit's own screen on iPhone (camera permission).
 */

/** Why a scan gave no code; each has its own message. */
export type ScanFailure = "permission" | "installing" | "failed"

export class ScanError extends Error {
  constructor(readonly reason: ScanFailure) {
    super(`barcode_scan_${reason}`)
  }
}

type Scanner = typeof Mlkit

/** Products carry EAN/UPC, shelves and labels Code 128/39 or ITF; a QR now and then. */
const formatsOf = ({ BarcodeFormat }: Scanner) => [
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Code128,
  BarcodeFormat.Code39,
  BarcodeFormat.Itf,
  BarcodeFormat.QrCode,
]

/** The plugin answers a closed scanner with "scan canceled." on both platforms. */
const cancelled = (error: unknown) =>
  error instanceof Error ? /cancel/i.test(error.message) : /cancel/i.test(String(error))

async function cameraAllowed({ BarcodeScanner }: Scanner): Promise<boolean> {
  const { camera } = await BarcodeScanner.checkPermissions()
  if (camera === "granted" || camera === "limited") {
    return true
  }
  // Once refused, iOS asks no more: only the Settings app can allow it
  if (camera === "denied") {
    return false
  }
  const asked = await BarcodeScanner.requestPermissions()
  return asked.camera === "granted" || asked.camera === "limited"
}

/**
 * The code under the camera, or null when the person closed the scanner
 * (or this is a browser). Throws `ScanError` with the reason otherwise.
 */
export async function scanBarcode(): Promise<string | null> {
  if (!isNativeApp()) {
    return null
  }
  const scanner = await import("@capacitor-mlkit/barcode-scanning")
  const { BarcodeScanner } = scanner
  // A permission prompt or Google's scanner screen sends the app to the
  // background for a moment: that is not leaving the app
  const release = holdAppLock()
  try {
    if (nativePlatform() === "android") {
      const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
      if (!available) {
        // The first scan on a phone downloads Google's module; it may already be on its way
        await BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => undefined)
        throw new ScanError("installing")
      }
    } else if (!(await cameraAllowed(scanner))) {
      throw new ScanError("permission")
    }
    let barcodes
    try {
      ;({ barcodes } = await BarcodeScanner.scan({ formats: formatsOf(scanner) }))
    } catch (error) {
      if (cancelled(error)) {
        return null
      }
      throw new ScanError("failed")
    }
    const first = barcodes[0]
    const code = (first?.rawValue ?? first?.displayValue ?? "").trim()
    return code === "" ? null : code
  } finally {
    release()
  }
}

/** The app's page in the phone's Settings, to allow the camera after a refusal. */
export async function openAppSettings(): Promise<void> {
  if (!isNativeApp()) {
    return
  }
  const { BarcodeScanner } = await import("@capacitor-mlkit/barcode-scanning")
  await BarcodeScanner.openSettings()
}
