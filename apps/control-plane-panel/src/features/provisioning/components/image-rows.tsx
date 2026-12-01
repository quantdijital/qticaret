import type { ReactNode } from "react"
import type { TFunction } from "i18next"
import type { ImageRelease, ShopImages } from "@/features/provisioning/api"

/** `sha256:` and 12 hex: how an image id is shown. */
export const shortId = (id: string) => id.replace(/^sha256:/, "").slice(0, 12)

const releaseText = (t: TFunction, release: ImageRelease) =>
  `${release.version ?? t("images.unknownVersion")} · ${shortId(release.backend.id)}`

/**
 * F16: the images the shop runs and ran before its last upgrade, as rows
 * of the upgrade card (the reference in the title, for whoever needs it).
 */
export function imageRows(t: TFunction, images: ShopImages): [string, ReactNode][] {
  const { current, previous } = images
  return [
    [
      t("images.current"),
      <span key="current" title={current.backend.ref}>
        {releaseText(t, current)}
      </span>,
    ],
    [
      t("images.storefront"),
      <span key="web" title={current.storefront.ref}>
        {shortId(current.storefront.id)}
      </span>,
    ],
    [
      t("images.previous"),
      previous ? (
        <span key="previous" title={previous.backend.ref}>
          {releaseText(t, previous)}
        </span>
      ) : (
        t("images.none")
      ),
    ],
  ]
}
