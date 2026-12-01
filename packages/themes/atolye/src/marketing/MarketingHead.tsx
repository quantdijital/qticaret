import { fieldMark } from "@qticaret/ui"
import type { HeadLinesView, ImageView } from "@qticaret/ui"
import { cn } from "@qticaret/ui/lib/utils"
import { TitleText } from "../parts/TitleText"
import { HeadEyebrow } from "../sections/head-lines"

/**
 * A marketing section's head (satış sitesi planı): the shop's upper line,
 * its h2 and a short intro at reading measure, left on the section's start
 * or centred with the look (`group-data-[align=center]/look`). No title:
 * nothing drawn (the section is named by its `aria-label`). `wide` lets
 * the intro run a little longer beside a table.
 */
export function MarketingHead({
  id,
  title,
  intro,
  lines,
  marks,
  className,
}: {
  id: string
  title: string | null
  intro: string | null
  lines: HeadLinesView
  marks?: boolean | undefined
  className?: string
}) {
  if (!title && !intro && !lines.eyebrow) {
    return null
  }
  return (
    <div
      className={cn(
        "flex max-w-2xl flex-col gap-3 group-data-[align=center]/look:mx-auto group-data-[align=center]/look:items-center group-data-[align=center]/look:text-center",
        className
      )}
    >
      <HeadEyebrow lines={lines} marks={marks} />
      {title && (
        <h2 id={id} {...fieldMark(marks, "title")}>
          <TitleText text={title} />
        </h2>
      )}
      {intro && (
        <p className="text-pretty text-text-2 lg:text-lead" {...fieldMark(marks, "intro")}>
          {intro}
        </p>
      )}
    </div>
  )
}

/** The section's name for a screen reader: its heading when it has one, else its label. */
export const named = (id: string, title: string | null, label: string) =>
  title ? { "aria-labelledby": id } : { "aria-label": label }

/**
 * A library picture drawn at its own shape inside the box the caller
 * sizes (a logo, a face): its AVIF and WebP versions when the library has
 * them, its width and height set (no shift), lazy (never a first screen's
 * picture). No inline style (CSP): the box is the caller's classes.
 */
export function MarkPicture({
  image,
  sizes,
  className,
  alt = image.alt,
}: {
  image: ImageView
  sizes: string
  className?: string
  alt?: string
}) {
  return (
    <picture className="contents">
      {image.sources.avif && <source type="image/avif" srcSet={image.sources.avif} sizes={sizes} />}
      {image.sources.webp && <source type="image/webp" srcSet={image.sources.webp} sizes={sizes} />}
      <img
        src={image.src}
        alt={alt}
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading="lazy"
        decoding="async"
        className={className}
      />
    </picture>
  )
}
