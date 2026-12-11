import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog"

export interface GalleryImage {
  key: string
  /** Where the image is read, behind the reader's own session. */
  src: string
  /** Its name for a screen reader ("Görsel 1"). */
  label: string
  width: number
  height: number
}

/**
 * A message's images as thumbnails that wrap; one opens large in a
 * lightbox over the page (closed with Esc, the button or a click outside).
 */
export function ImageGallery({ images }: { images: readonly GalleryImage[] }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const [open, setOpen] = useState<GalleryImage | null>(null)
  if (images.length === 0) {
    return null
  }
  return (
    <>
      <ul className="flex flex-wrap gap-2" aria-label={t("attachments.images")}>
        {images.map((image) => (
          <li key={image.key}>
            <button
              type="button"
              aria-label={t("attachments.open", { name: image.label })}
              onClick={() => {
                setOpen(image)
              }}
              className="block size-20 overflow-hidden rounded-md border bg-muted outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring sm:size-24"
            >
              <img
                src={image.src}
                alt={image.label}
                width={image.width}
                height={image.height}
                loading="lazy"
                className="size-full object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      <Dialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) {
            setOpen(null)
          }
        }}
      >
        <DialogContent
          placement="center"
          size="xl"
          aria-describedby={undefined}
          className="w-[calc(100vw-2rem)] p-3 pt-12 sm:max-w-5xl sm:p-4 sm:pt-14"
        >
          <DialogTitle className="sr-only">{open?.label ?? t("attachments.image")}</DialogTitle>
          {open ? (
            <img
              src={open.src}
              alt={open.label}
              width={open.width}
              height={open.height}
              className="mx-auto h-auto max-h-[80dvh] w-auto max-w-full rounded-md object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
