// A transparent pixel: what a broken image shows instead, over its grey ground
export const BLANK_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

// By its tag: an image of another document (a frame) is no instance of this window's class
const isImage = (node: EventTarget | null): node is HTMLImageElement =>
  node !== null && (node as Element).tagName === "IMG"

/**
 * An image that does not load (a moved file, storage down) is marked
 * `data-broken` and shows a transparent pixel over the base style's grey
 * ground, at the size its classes give it: the browser's torn-page icon and
 * its alt text spread across the card (Medya, Ürünler; 2026-12-12) never
 * show. The alt text stays for screen readers. A new `src` that loads
 * unmarks it.
 */
export function trackBrokenImages(target: Document = document): void {
  const mark = (img: HTMLImageElement) => {
    img.dataset["broken"] = ""
    if (img.getAttribute("src") !== BLANK_IMAGE) {
      img.removeAttribute("srcset")
      img.setAttribute("src", BLANK_IMAGE)
    }
  }
  target.addEventListener(
    "error",
    (event) => {
      if (isImage(event.target)) {
        mark(event.target)
      }
    },
    true
  )
  target.addEventListener(
    "load",
    (event) => {
      const img = event.target
      if (isImage(img) && "broken" in img.dataset && img.getAttribute("src") !== BLANK_IMAGE) {
        delete img.dataset["broken"]
      }
    },
    true
  )
  // One that failed before this listened
  for (const img of target.querySelectorAll("img")) {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) {
      mark(img)
    }
  }
}
