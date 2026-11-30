import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import type { ImageView } from "@qticaret/ui"
import { t } from "@/lib/i18n"
import { Gallery } from "../../../../../packages/themes/atolye/src/product/Gallery"
import { galleryWords } from "../../../../../packages/themes/atolye/src/product/words"

/**
 * The gallery's thumbnails in a column left of the main picture
 * (`product_main.thumbs_place`): the default draws exactly what it drew
 * before; `left` places the same list in a reserved column from 640 px,
 * the main picture still first in the order a keyboard and a screen reader
 * meet; one picture alone has no thumbnails, so no column either.
 */

const picture = (name: string): ImageView => ({
  src: `/media/${name}.webp`,
  alt: name,
  width: 1000,
  height: 1000,
  sources: { avif: null, webp: null },
})

const images = ["set", "kirmizi", "yesil", "yakin"].map(picture)
const words = galleryWords(t)

const render = (props: Partial<Parameters<typeof Gallery>[0]> = {}) =>
  renderToStaticMarkup(createElement(Gallery, { images, initial: "Ş", words, ...props }))

describe("the gallery's thumbnails' place", () => {
  it("draws below as before when the shop left it", () => {
    expect(render({ thumbsPlace: "below" })).toBe(render())
    expect(render()).not.toContain("data-thumbs")
    expect(render()).not.toContain("gf-thumbs-side")
  })

  it("stands them in a reserved column left of the main picture from 640 px", () => {
    const html = render({ thumbsPlace: "left" })
    expect(html).toContain('data-thumbs="left"')
    expect(html).toContain("sm:grid-cols-[4.5rem_minmax(0,1fr)]")
    expect(html).toMatch(/class="gf-thumbs-side[^"]*sm:col-start-1/)
    // The main picture still comes first, the thumbnails after it
    expect(html.indexOf('id="gorsel-1"')).toBeLessThan(html.indexOf('id="gorsel-kucukleri"'))
    // The same thumbnails, the shown one marked as before
    expect(html.match(/href="#gorsel-\d+"/g)).toHaveLength(4)
    expect(html.match(/aria-current="true"/g)).toHaveLength(1)
  })

  it("draws no column for a single picture", () => {
    const html = render({ images: [picture("set")], thumbsPlace: "left" })
    expect(html).not.toContain("data-thumbs")
    expect(html).toBe(render({ images: [picture("set")] }))
  })
})
