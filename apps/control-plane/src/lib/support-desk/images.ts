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

/** What an image's caller allows, and the keys its refusals carry. */
export interface ImageRules {
  /** The file as sent. */
  maxBytes: number
  /** The file as kept, after it was re-encoded. */
  storedMaxBytes: number
  /** The longest side kept. */
  maxSide: number
  /** Decoded pixels at most (a small file declaring more is a bomb). */
  maxInputPixels: number
  /** A square of `maxSide`, the picture centred on a transparent ground (a site icon). */
  square?: true
  /** Kept as a PNG whatever it came as (a site icon every browser reads). */
  asPng?: true
  errors: { type: string; tooLarge: string; busy: string }
}

const SUPPORT_RULES: ImageRules = {
  maxBytes: SUPPORT_ATTACHMENT_MAX_BYTES,
  storedMaxBytes: SUPPORT_ATTACHMENT_STORED_MAX_BYTES,
  maxSide: SUPPORT_ATTACHMENT_MAX_SIDE,
  maxInputPixels: MAX_INPUT_PIXELS,
  errors: {
    type: "support.attachment_type",
    tooLarge: "support.attachment_too_large",
    busy: "support.busy",
  },
}

const read = (bytes: Buffer, maxInputPixels: number): Sharp =>
  sharp(bytes, {
    limitInputPixels: maxInputPixels,
    failOn: "error",
    animated: false,
  })

/**
 * The image re-encoded as it is kept; 400 `support.attachment_type` /
 * `…_too_large` otherwise, and `support.busy` (503) while two others are
 * being drawn.
 */
export async function cleanSupportImage(bytes: Buffer): Promise<CleanSupportImage> {
  return cleanImage(bytes, SUPPORT_RULES)
}

/**
 * Any image the control plane keeps (support images, the panel's logos and
 * site icon, 2026-12-10) by the same checks: its first bytes and its
 * decoder agree on JPEG, PNG or WebP, then it is drawn again without any
 * metadata. The two at a time are counted together, whoever asks.
 */
export async function cleanImage(bytes: Buffer, rules: ImageRules): Promise<CleanSupportImage> {
  if (running >= MAX_AT_ONCE) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, rules.errors.busy)
  }
  running += 1
  try {
    return await clean(bytes, rules)
  } finally {
    running -= 1
  }
}

async function clean(bytes: Buffer, rules: ImageRules): Promise<CleanSupportImage> {
  const refused = (key: string) => new MedusaError(MedusaError.Types.INVALID_DATA, key)
  if (bytes.length === 0 || bytes.length > rules.maxBytes) {
    throw refused(bytes.length === 0 ? rules.errors.type : rules.errors.tooLarge)
  }
  const sniffed = sniffSupportImage(bytes)
  if (sniffed === null) {
    throw refused(rules.errors.type)
  }
  const kept: SupportImageType = rules.asPng ? "image/png" : sniffed
  let clean: { data: Buffer; info: sharp.OutputInfo }
  try {
    const meta = await read(bytes, rules.maxInputPixels).metadata()
    if (FORMAT[meta.format] !== sniffed) {
      throw refused(rules.errors.type)
    }
    const resized = read(bytes, rules.maxInputPixels)
      .rotate()
      .resize({
        width: rules.maxSide,
        height: rules.maxSide,
        fit: rules.square ? "contain" : "inside",
        withoutEnlargement: rules.square !== true,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
    clean = await ENCODERS[kept](resized.toColourspace("srgb")).toBuffer({
      resolveWithObject: true,
    })
  } catch (error) {
    if (error instanceof MedusaError) {
      throw error
    }
    // A header that passed over pixels the decoder cannot read, or past the pixel bound
    throw refused(rules.errors.type)
  }
  if (clean.data.length > rules.storedMaxBytes) {
    throw refused(rules.errors.tooLarge)
  }
  return {
    data: clean.data,
    mimeType: kept,
    width: clean.info.width,
    height: clean.info.height,
  }
}
