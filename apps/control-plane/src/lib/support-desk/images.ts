import { MedusaError } from "@medusajs/framework/utils"
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_ATTACHMENT_MAX_SIDE,
  SUPPORT_ATTACHMENT_STORED_MAX_BYTES,
  sniffSupportImage,
} from "@qticaret/types/control-plane"
import type { SupportImageType } from "@qticaret/types/control-plane"
import sharp from "sharp"
import type { Sharp } from "sharp"

/**
 * A support image as it is kept (adr/0061 Ek "Destek talepleri",
 * 2026-12-01): JPEG, PNG or WebP by its first bytes and again by what the
 * decoder reads (both must agree; SVG, GIF, HEIC, AVIF and anything else
 * are refused before a decoder sees them), upright by its EXIF
 * orientation, at most 2560 px a side, in sRGB, re-encoded in its own
 * format with no metadata at all (sharp writes none unless asked: no EXIF,
 * no GPS, no ICC, no XMP, and whatever else the file carried is gone with
 * the old encoding). Only the first frame of an animated WebP is kept.
 */

// Security review M1: a 2560 px copy needs no more; a 5 MB PNG declaring more is a bomb
const MAX_INPUT_PIXELS = 25_000_000
// Security review M1: decoded pixels are the memory; two images at a time, the rest refused
const MAX_AT_ONCE = 2

// Only this module draws with sharp here: no cache kept, few threads per image
sharp.cache(false)
sharp.concurrency(2)

let running = 0

const FORMAT: Readonly<Record<string, SupportImageType>> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
}

const ENCODERS: Record<SupportImageType, (image: Sharp) => Sharp> = {
  "image/jpeg": (image) => image.jpeg({ quality: 85, mozjpeg: true }),
  "image/png": (image) => image.png({ compressionLevel: 9 }),
  "image/webp": (image) => image.webp({ quality: 85 }),
}

export interface CleanSupportImage {
  data: Buffer
  mimeType: SupportImageType
  width: number
  height: number
}

const busy = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, "support.busy")

const refused = (key: "support.attachment_type" | "support.attachment_too_large") =>
  new MedusaError(MedusaError.Types.INVALID_DATA, key)

const read = (bytes: Buffer): Sharp =>
  sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false })

/**
 * The image re-encoded as it is kept; 400 `support.attachment_type` /
 * `…_too_large` otherwise, and `support.busy` (503) while two others are
 * being drawn.
 */
export async function cleanSupportImage(bytes: Buffer): Promise<CleanSupportImage> {
  if (running >= MAX_AT_ONCE) {
    throw busy()
  }
  running += 1
  try {
    return await clean(bytes)
  } finally {
    running -= 1
  }
}

async function clean(bytes: Buffer): Promise<CleanSupportImage> {
  if (bytes.length === 0 || bytes.length > SUPPORT_ATTACHMENT_MAX_BYTES) {
    throw refused(bytes.length === 0 ? "support.attachment_type" : "support.attachment_too_large")
  }
  const sniffed = sniffSupportImage(bytes)
  if (sniffed === null) {
    throw refused("support.attachment_type")
  }
  let clean: { data: Buffer; info: sharp.OutputInfo }
  try {
    const meta = await read(bytes).metadata()
    if (FORMAT[meta.format] !== sniffed) {
      throw refused("support.attachment_type")
    }
    const resized = read(bytes).rotate().resize({
      width: SUPPORT_ATTACHMENT_MAX_SIDE,
      height: SUPPORT_ATTACHMENT_MAX_SIDE,
      fit: "inside",
      withoutEnlargement: true,
    })
    clean = await ENCODERS[sniffed](resized.toColourspace("srgb")).toBuffer({
      resolveWithObject: true,
    })
  } catch (error) {
    if (error instanceof MedusaError) {
      throw error
    }
    // A header that passed over pixels the decoder cannot read, or past the pixel bound
    throw refused("support.attachment_type")
  }
  if (clean.data.length > SUPPORT_ATTACHMENT_STORED_MAX_BYTES) {
    throw refused("support.attachment_too_large")
  }
  return { data: clean.data, mimeType: sniffed, width: clean.info.width, height: clean.info.height }
}
