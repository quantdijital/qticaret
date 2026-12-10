import {
  CP_APPEARANCE_FAVICON_SIDE,
  CP_APPEARANCE_IMAGE_MAX_BYTES,
  CP_APPEARANCE_IMAGE_STORED_MAX_BYTES,
  CP_APPEARANCE_LOGO_MAX_SIDE,
} from "@qticaret/types/control-plane"
import type { CpAppearanceImageKind } from "@qticaret/types/control-plane"
import { cleanImage } from "../support-desk/images"
import type { CleanSupportImage, ImageRules } from "../support-desk/images"

const ERRORS = {
  type: "cp.appearance_image_type",
  tooLarge: "cp.appearance_image_too_large",
  busy: "cp.appearance_busy",
}

const LOGO: ImageRules = {
  maxBytes: CP_APPEARANCE_IMAGE_MAX_BYTES,
  storedMaxBytes: CP_APPEARANCE_IMAGE_STORED_MAX_BYTES,
  maxSide: CP_APPEARANCE_LOGO_MAX_SIDE,
  errors: ERRORS,
}

const FAVICON: ImageRules = {
  ...LOGO,
  maxSide: CP_APPEARANCE_FAVICON_SIDE,
  square: true,
  asPng: true,
}

/**
 * A logo or the site icon as it is kept (adr/0061 Ek 2026-12-10), by the
 * support images' checks (the same sniffing, decoder and re-encoding, no
 * metadata kept): JPEG, PNG or WebP only. SVG is refused, not cleaned: a
 * logo is a picture, and no SVG sanitizer is trusted here. A logo at most
 * 1024 px a side in its own format; the site icon a 256 px PNG square.
 * 400 `cp.appearance_image_type` / `cp.appearance_image_too_large`.
 */
export function cleanAppearanceImage(
  kind: CpAppearanceImageKind,
  bytes: Buffer
): Promise<CleanSupportImage> {
  return cleanImage(bytes, kind === "favicon" ? FAVICON : LOGO)
}
