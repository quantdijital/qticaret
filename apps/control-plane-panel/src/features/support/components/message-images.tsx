import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import type { SupportAttachment } from "@qticaret/types/control-plane"
import { ImageGallery } from "@qticaret/admin-ui/patterns/image-gallery"
import { supportImageUrl } from "@/features/support/api"

/** A message's images: thumbnails that open large. */
export function MessageImages({
  requestId,
  attachments,
}: {
  requestId: string
  attachments: readonly SupportAttachment[] | undefined
}) {
  const { t } = useTranslation()
  const images = useMemo(
    () =>
      (attachments ?? []).map((one, index) => ({
        key: one.id,
        src: supportImageUrl(requestId, one.id),
        label: t("support.images.label", { number: index + 1 }),
        width: one.width,
        height: one.height,
      })),
    [attachments, requestId, t]
  )
  return <ImageGallery images={images} />
}
