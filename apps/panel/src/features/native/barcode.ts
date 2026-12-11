import { registerPlugin } from "@capacitor/core"
// Types only: the plugin itself is loaded with import() in the app
import type * as Mlkit from "@capacitor-mlkit/barcode-scanning"
import { holdAppLock } from "./app-lock-store"
import { isNativeApp, nativePlatform } from "./platform"

/**
 * Reading a product's barcode with the phone's camera (adr/0094 §9), in
 * the store app only: Google's ready-made scanner on Android (ML Kit, no
 * camera permission of ours), the app's own AVFoundation scanner on iPhone
 * (`CameraBarcode`, apps/panel-app/ios/App/App/CameraBarcodePlugin.swift;
 * camera permission). ML Kit is left out of the iPhone build: it has no
 * Apple Silicon simulator build.
 */

/** Why a scan gave no code; each has its own message. */
export type ScanFailure = "permission" | "installing" | "failed"

export class ScanError extends Error {
  constructor(readonly reason: ScanFailure) {
    super(`barcode_scan_${reason}`)
  }
}

/** The iPhone scanner's texts; without them it shows Turkish ones of its own. */
export interface ScanLabels {
  cancel: string
  torch: string
  hint: string
}

type CameraState = "granted" | "denied" | "prompt"

/** The app's own iPhone plugin (registered in PanelBridgeViewController.swift). */
interface CameraBarcodePlugin {
  checkPermissions(): Promise<{ camera: CameraState }>
  requestPermissions(): Promise<{ camera: CameraState }>
  scan(options: { cancelText?: string; torchText?: string; hintText?: string }): Promise<{
    code: string
    format: string
  }>
  openSettings(): Promise<void>
}

let cameraBarcode: CameraBarcodePlugin | undefined
const iosScanner = () => (cameraBarcode ??= registerPlugin<CameraBarcodePlugin>("CameraBarcode"))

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

/** ML Kit answers a closed scanner with "scan canceled."; the iPhone plugin with `CANCELED`. */
const cancelled = (error: unknown) =>
  error instanceof Error ? /cancel/i.test(error.message) : /cancel/i.test(String(error))

const errorCode = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined

/** A code as typed by hand: trimmed, and nothing when empty. */
const codeOf = (value: string | undefined) => {
  const code = (value ?? "").trim()
  return code === "" ? null : code
}

/**
 * Apple reads a UPC-A as an EAN-13 with a leading 0; ML Kit (Android) and
 * the product's label give its 12 digits, so the iPhone says the same.
 */
export const upcAOf = (code: string, format: string) =>
  format === "ean13" && /^0\d{12}$/.test(code) ? code.slice(1) : code

async function iosCameraAllowed(plugin: CameraBarcodePlugin): Promise<boolean> {
  const { camera } = await plugin.checkPermissions()
  if (camera === "granted") {
    return true
  }
  // Once refused, iOS asks no more: only the Settings app can allow it
  if (camera === "denied") {
    return false
  }
  const asked = await plugin.requestPermissions()
  return asked.camera === "granted"
}

async function scanOnIphone(labels?: ScanLabels): Promise<string | null> {
  const plugin = iosScanner()
  if (!(await iosCameraAllowed(plugin))) {
    throw new ScanError("permission")
  }
  let result
  try {
    result = await plugin.scan(
      labels ? { cancelText: labels.cancel, torchText: labels.torch, hintText: labels.hint } : {}
    )
  } catch (error) {
    const code = errorCode(error)
    if (code === "CANCELED") {
      return null
    }
    // A camera the person turned off meanwhile; anything else (no camera,
    // as on the simulator) is a failed scan
    throw new ScanError(code === "PERMISSION" ? "permission" : "failed")
  }
  const code = codeOf(result.code)
  return code === null ? null : upcAOf(code, result.format)
}

async function scanOnAndroid(): Promise<string | null> {
  const scanner = await import("@capacitor-mlkit/barcode-scanning")
  const { BarcodeScanner } = scanner
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
  if (!available) {
    // The first scan on a phone downloads Google's module; it may already be on its way
    await BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => undefined)
    throw new ScanError("installing")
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
  return codeOf(first?.rawValue ?? first?.displayValue)
}

/**
 * The code under the camera, or null when the person closed the scanner
 * (or this is a browser). Throws `ScanError` with the reason otherwise.
 */
export async function scanBarcode(labels?: ScanLabels): Promise<string | null> {
  if (!isNativeApp()) {
    return null
  }
  // A permission prompt or Google's scanner screen sends the app to the
  // background for a moment: that is not leaving the app
  const release = holdAppLock()
  try {
    return nativePlatform() === "android" ? await scanOnAndroid() : await scanOnIphone(labels)
  } finally {
    release()
  }
}

/** The app's page in the phone's Settings, to allow the camera after a refusal. */
export async function openAppSettings(): Promise<void> {
  if (!isNativeApp()) {
    return
  }
  if (nativePlatform() === "android") {
    const { BarcodeScanner } = await import("@capacitor-mlkit/barcode-scanning")
    await BarcodeScanner.openSettings()
    return
  }
  await iosScanner().openSettings()
}
