import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { prepareImage } from "../../lib/media"
import { logger } from "../../lib/logging"
import { MEDIA_MODULE } from "../../modules/media"
import type MediaModuleService from "../../modules/media/service"
import { storePublicFile } from "../../workflows/media/files"
import { registerMediaWorkflow } from "../../workflows/media/workflows"
import type { ImageResolver } from "./layout-file"
import { profilePath } from "./profile"
import type { LoadedProfile } from "./profile"

const PICTURE = /\.(png|jpe?g|webp|avif)$/i

/**
 * The library name of a profile's picture: its own name and a digest of
 * its bytes, so loading again finds the same picture and a changed one
 * is a new image (`profil-tema-1a2b3c4d5e.webp`).
 */
export function profileImageName(file: string, bytes: Buffer): string {
  const stem = path
    .basename(file, path.extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 10)
  return `profil-${stem || "gorsel"}-${digest}${path.extname(file).toLowerCase()}`
}

/**
 * Makes a profile's pictures images of the shop's media library, as the
 * panel's upload does (F3.3): checked by their bytes and cleaned
 * (`prepareImage`), stored and recorded (`registerMediaWorkflow`, kept in
 * the library). A picture loaded before (same name and bytes) is found,
 * not stored twice. Only a picture file inside the profile's folder.
 */
export function profileImageResolver(
  container: MedusaContainer,
  loaded: LoadedProfile
): ImageResolver {
  const media = container.resolve<MediaModuleService>(MEDIA_MODULE)
  return async ({ file, alt }) => {
    if (!PICTURE.test(file)) {
      throw new Error(`shop profile: ${file} is not a picture (png, jpg, webp, avif)`)
    }
    const bytes = await readFile(profilePath(loaded, file))
    const image = await prepareImage(bytes, profileImageName(file, bytes), "image")
    const [known] = await media.listMediaAssets(
      { filename: image.filename, in_library: true },
      { select: ["id", "url"], take: 1 }
    )
    if (known) {
      return { url: known.url, alt }
    }
    const stored = await storePublicFile(container, image.filename, image.mimeType, image.buffer)
    const { result } = await registerMediaWorkflow(container).run({
      input: { file_ids: [stored.id], library: true, uploaded_by: null },
    })
    const asset = result[0]
    if (!asset) {
      throw new Error(`shop profile: ${file} was not recorded`)
    }
    logger.info({ event: "shop_profile.image_saved", file }, "picture added to the media library")
    return { url: asset.url, alt }
  }
}
