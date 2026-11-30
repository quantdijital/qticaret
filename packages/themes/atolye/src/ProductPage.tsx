import { Info } from "lucide-react"
import type { ProductPageView, ThemeActions, Translate } from "@qticaret/ui"
import { cn } from "@qticaret/ui/lib/utils"
import { Container } from "./parts/Container"
import { ProductGrid } from "./parts/ProductCard"
import { Trail } from "./parts/Trail"
import { AskOnWhatsApp } from "./product/AskOnWhatsApp"
import { Assurances } from "./product/Assurances"
import { Booking } from "./product/Booking"
import { BookingRequest, BookingRequestToggle } from "./product/BookingRequest"
import { bookingWords } from "./product/booking-words"
import { requestWords } from "./product/request-words"
import { Buy } from "./product/Buy"
import { Community } from "./product/Community"
import { Details } from "./product/Details"
import { Favorite } from "./product/Favorite"
import { Gallery } from "./product/Gallery"
import { thumbsBeside } from "./product/gallery-slides"
import { Headline } from "./product/Headline"
import { Summary } from "./product/Summary"
import {
  addonWords,
  alertWords,
  buyWords,
  favoriteWords,
  galleryWords,
  giftWords,
  installmentWords,
} from "./product/words"
import { Blocks, type Subscribe } from "./sections/Blocks"
import { Look } from "./sections/Look"
import { SectionHead } from "./sections/SectionHead"

/**
 * A product (docs/tema/yon-2026-11-05.md, Grafit; sahip 2026-11-05): the
 * trail, then the photographs (from 768 px half the row, from 1280 px
 * seven twelfths and 680 px at most: a square in a soft well filling its
 * column's width, its thumbnails right under it) beside
 * the buy column: the name and its stars, the price with its instalments
 * in one line (the table in a dialog), the options and add-ons, "add to
 * cart" with the favourite heart, the legal note before the purchase and
 * the delivery facts. Right below:
 * the description and the ruled spec table as two tabs, then the reviews
 * at once, the questions, the category's other products, and the
 * sections the shop put under every product (adr/0049). On a phone a buy
 * bar takes the bottom once the button has scrolled away.
 */
/**
 * The top row with the thumbnails left of the square (`product_main.thumbs_place`,
 * from 1440 px): the gallery's column of `.gf-product-top` (seven twelfths,
 * 680 px at most) plus the thumbnails' column and its gap (5.5rem + 0.75rem,
 * Gallery), taken from the buy column, so the square keeps its size.
 */
const BESIDE_GRID =
  "min-[90rem]:grid-cols-[calc(min(calc((100%_-_var(--gap-columns))_*_7_/_12),42.5rem)_+_6.25rem)_minmax(0,1fr)]"

export function ProductPage({
  view,
  t,
  actions,
  subscribe,
}: {
  view: ProductPageView
  t: Translate
  actions: ThemeActions
  subscribe?: Subscribe | undefined
}) {
  const sections = view.sections ?? []
  const percents = [
    ...new Set(
      view.variants.flatMap((variant) =>
        typeof variant.price?.discount === "number" ? [variant.price.discount] : []
      )
    ),
  ]
  const gift = view.giftCard && actions.addGiftToCart ? actions.addGiftToCart : null
  const addons =
    !view.giftCard && view.addons && view.addons.length > 0 && actions.addAddonsToCart
      ? { action: actions.addAddonsToCart, fields: view.addons, words: addonWords(t) }
      : null
  // A dated product (adr/0076 §10): departures and counts in place of "add to cart"
  const booking =
    view.booking && actions.addBookingToCart
      ? { view: view.booking, action: actions.addBookingToCart }
      : null
  // A call-me request (adr/0076 Ek 2026-11-23): in place of the cart, or under it
  const saleMode = booking?.view.saleMode
  const request =
    booking && actions.requestBooking && (saleMode === "request" || saleMode === "both")
      ? {
          mode: saleMode,
          form:
            saleMode === "request" ? (
              <BookingRequest
                productId={view.id}
                view={booking.view}
                action={actions.requestBooking}
                words={requestWords(t)}
              />
            ) : (
              <BookingRequestToggle
                productId={view.id}
                view={booking.view}
                action={actions.requestBooking}
                words={requestWords(t)}
              />
            ),
        }
      : null
  return (
    <>
      {/* The product's own block: the design's main section, in its look when the shop set one */}
      <Look id={view.main?.id} look={view.main?.look} main>
        {/* A draft's signed preview says so above everything (F18), as the home page's draft does */}
        {view.notice && (
          <Container className="pt-4">
            <p role="status" className="rounded-media bg-highlight-soft p-4 text-sm font-semibold">
              {view.notice}
            </p>
          </Container>
        )}
        <Container className="pt-4 lg:pt-6">
          <Trail items={view.breadcrumbs} label={t("nav.breadcrumbs")} compact />
        </Container>
        <Container
          data-gf-clear=""
          className={cn(
            "gf-product-top mt-4 grid gap-8 md:gap-(--gap-columns) lg:mt-6",
            thumbsBeside(view.main?.thumbsPlace, view.images, view.videos) && BESIDE_GRID
          )}
        >
          <div className="min-w-0">
            <div className="md:sticky md:top-(--gf-stick-top)">
              <Gallery
                images={view.images}
                videos={view.videos ?? []}
                own={Object.fromEntries(
                  view.variants.flatMap((variant) =>
                    variant.images && variant.images.length > 0
                      ? [[variant.id, variant.images]]
                      : []
                  )
                )}
                openOn={view.galleryVariantId ?? null}
                initial={view.title.trim().charAt(0).toLocaleUpperCase("tr")}
                words={galleryWords(t)}
                {...(view.main?.imageRatio ? { ratio: view.main.imageRatio } : {})}
                {...(view.main?.thumbsPlace ? { thumbsPlace: view.main.thumbsPlace } : {})}
              />
            </div>
          </div>
          <div className="@container min-w-0 lg:pl-(--space-lg)">
            <div className="gf-buy-stack flex flex-col gap-6 md:sticky md:top-(--gf-stick-top)">
              <Headline view={view} t={t} />
              {booking ? (
                <Booking
                  productId={view.id}
                  view={booking.view}
                  action={booking.action}
                  favorite={
                    <Favorite
                      productId={view.id}
                      signedIn={view.signedIn}
                      loginPath={view.loginPath}
                      add={actions.addFavorite}
                      words={favoriteWords(t)}
                    />
                  }
                  summary={view.summaryHtml ? <Summary html={view.summaryHtml} /> : null}
                  whatsapp={
                    view.whatsappHref ? <AskOnWhatsApp href={view.whatsappHref} t={t} /> : null
                  }
                  words={bookingWords(t)}
                  request={request}
                />
              ) : (
                <Buy
                  productId={view.id}
                  title={view.title}
                  image={view.images[0] ?? null}
                  options={view.options}
                  variants={view.variants}
                  selectedVariantId={view.selectedVariantId}
                  addToCart={actions.addToCart}
                  gift={gift ? { action: gift, words: giftWords(t) } : null}
                  addons={addons}
                  favorite={{
                    add: actions.addFavorite,
                    loginPath: view.loginPath,
                    words: favoriteWords(t),
                  }}
                  installments={{ load: actions.installments, words: installmentWords(t) }}
                  stockAlert={{ action: actions.stockAlert, words: alertWords(t) }}
                  signedIn={view.signedIn}
                  summary={view.summaryHtml ? <Summary html={view.summaryHtml} /> : null}
                  whatsapp={
                    view.whatsappHref ? <AskOnWhatsApp href={view.whatsappHref} t={t} /> : null
                  }
                  maxQuantity={view.maxQuantity ?? null}
                  words={buyWords(t, percents)}
                />
              )}
              {/* Before the purchase, beside the buy form (MSY md. 5/1-h, 6/2): the storefront's words */}
              {view.withdrawalNote && (
                <p className="flex items-start gap-3 rounded-media gf-box p-4 text-sm font-semibold">
                  <Info className="size-5 shrink-0" aria-hidden="true" strokeWidth={2} />
                  {view.withdrawalNote}
                </p>
              )}
              <Assurances view={view} t={t} />
            </div>
          </div>
        </Container>

        <Container
          data-gf-clear=""
          className="flex flex-col gap-(--section-gap) pt-(--section-gap)"
        >
          <Details view={view} t={t} />
          <Community view={view} t={t} actions={actions} />
          {view.related.length > 0 && (
            <section aria-labelledby="benzer-urunler" className="flex flex-col gap-(--head-gap)">
              <SectionHead
                id="benzer-urunler"
                title={t(view.unshipped ? "product.related_plain" : "product.related")}
              />
              <ProductGrid
                products={view.related.slice(0, 8)}
                t={t}
                quickAdd={actions.addToCart}
                wide
              />
            </section>
          )}
        </Container>
      </Look>

      {sections.length > 0 && (
        <Blocks sections={sections} t={t} subscribe={subscribe} quickAdd={actions.addToCart} />
      )}
    </>
  )
}
