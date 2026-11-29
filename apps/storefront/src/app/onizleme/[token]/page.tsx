import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { cache } from "react"
import type { StoreBodyImage, StoreContentTerm } from "@qticaret/types"
import { EditorBridgeLoader } from "@/components/editor-bridge/loader"
import { panelOrigins, storefrontEnv } from "@/lib/env"
import { requestT } from "@/lib/i18n/request"
import { designPreview } from "@/lib/store-api/design-preview"
import { isStoreApiError } from "@/lib/store-api/errors"
import { productPreview } from "@/lib/store-api/product-preview"
import { layoutPreview, layoutSession } from "@/lib/store-api/requests"
import { storeGet } from "@/lib/store-api/server"
import { postTerms } from "@/lib/views/posts"
import { previewPage } from "@/lib/views/preview"
import { isProductPreviewToken } from "@/lib/views/product-preview"
import { withPictures } from "@/lib/views/prose-images"
import { DesignPreviewScreen } from "@/screens/design-preview"
import { ProductPreviewScreen } from "@/screens/product-preview"
import { theme } from "@/theme"

type Params = Promise<{ token: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

interface PreviewEntry {
  title: string
  html: string
  published_at: string | null
  category?: StoreContentTerm | null
  tags?: StoreContentTerm[]
  images?: StoreBodyImage[]
}

const TOKEN = /^cnt_[0-9A-Za-z]{1,40}\.[0-9a-z]{1,12}\.[\w-]{43}$/
// The theme editor's draft (adr/0049)
const LAYOUT_TOKEN = /^sfl_[0-9A-Za-z]{1,40}\.[0-9a-z]{1,12}\.[\w-]{43}$/
// The theme editor's live session (adr/0065 §1): one address while the editor is open
const SESSION_TOKEN = /^sfs_[0-9a-f]{32}\.[0-9a-z]{1,12}\.[\w-]{43}$/
// A saved look (adr/0064): the gallery's card picture and "Önizle"
const DESIGN_TOKEN = /^sfd_[0-9A-Za-z]{1,40}\.[0-9a-z]{1,12}\.[\w-]{43}$/

/** The entry a signed link opens; null for one malformed, changed or past its day. */
const previewOf = cache(async (token: string): Promise<PreviewEntry | null> => {
  if (!TOKEN.test(token)) {
    return null
  }
  try {
    const { entry } = await storeGet<{ entry: PreviewEntry }>(
      `/store/content/preview/${encodeURIComponent(token)}`
    )
    return entry
  } catch (error) {
    if (isStoreApiError(error) && error.status === 404) {
      return null
    }
    throw error
  }
})

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const t = await requestT()
  const { token } = await params
  const found = SESSION_TOKEN.test(token)
    ? (await layoutSession(token)) && t("preview.design")
    : LAYOUT_TOKEN.test(token)
      ? (await layoutPreview(token)) && t("preview.design")
      : DESIGN_TOKEN.test(token)
        ? (await designPreview(token)) && t("preview.look")
        : isProductPreviewToken(token)
          ? (await productPreview(token))?.product.title
          : (await previewOf(token))?.title
  return {
    title: { absolute: found ? t("preview.title", { title: found }) : t("preview.gone") },
    // A preview is nobody's search result, nor a page to follow links from
    robots: "noindex,nofollow",
    referrer: "no-referrer",
  }
}

/**
 * `/onizleme/:token` (F18): a content page or post as it will read, draft
 * or not, from a link staff made in the panel (a day). Or the theme
 * editor's draft (adr/0049) with its header and footer: the home page, or
 * with `?sayfa=<path>` that storefront page (a product, a category, brand,
 * collection or landing, `/magaza`, `/blog`) with the draft's sections.
 * Or the theme editor's live session (adr/0065 §1): the same pages, the
 * draft as last saved, with the editor's bridge when framed by the panel.
 * Or a draft product's page as it will read (F18), `?variant=` chosen.
 * Or a saved look (adr/0064) on the same pages, as applying it would make
 * the draft; one that no longer opens sends the visitor to the live home.
 * Never indexed.
 */
export default async function PreviewPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const t = await requestT()
  const { token } = await params
  if (SESSION_TOKEN.test(token)) {
    const session = await layoutSession(token)
    if (!session) {
      notFound()
    }
    const { sayfa, icerik } = await searchParams
    // The panel's exact origin, as frame-ancestors names it; none set: no bridge
    const [panelOrigin] = panelOrigins(storefrontEnv())
    const nonce = (await headers()).get("x-nonce") ?? undefined
    return (
      <>
        <DesignPreviewScreen
          layout={session.layout}
          // The cart and the search too (adr/0065 Ek 2026-11-15), a content page in draft by its
          // id (adr/0073 §5); a shared link keeps today's pages
          target={previewPage(sayfa, { system: true, content: icerik })}
        />
        {panelOrigin && (
          <EditorBridgeLoader panelOrigin={panelOrigin} edition={session.edition} nonce={nonce} />
        )}
      </>
    )
  }
  if (LAYOUT_TOKEN.test(token)) {
    const layout = await layoutPreview(token)
    if (!layout) {
      notFound()
    }
    const { sayfa } = await searchParams
    return <DesignPreviewScreen layout={layout} target={previewPage(sayfa)} />
  }
  if (DESIGN_TOKEN.test(token)) {
    const layout = await designPreview(token)
    // An ended, renamed or removed look's link: the storefront as it is live (Shopify's
    // `preview_theme_id` that no longer names a theme shows the live one)
    if (!layout) {
      redirect("/")
    }
    const { sayfa, gorsel } = await searchParams
    return (
      <DesignPreviewScreen
        layout={layout}
        target={previewPage(sayfa)}
        // The gallery's card picture (`?gorsel=1`) shows the page alone, no preview band
        notice={gorsel === "1" ? null : t("preview.look_notice")}
      />
    )
  }
  if (isProductPreviewToken(token)) {
    const preview = await productPreview(token)
    if (!preview) {
      notFound()
    }
    const { variant } = await searchParams
    return (
      <ProductPreviewScreen
        preview={preview}
        variant={typeof variant === "string" ? variant : null}
      />
    )
  }
  const entry = await previewOf(token)
  if (!entry) {
    notFound()
  }
  return (
    <theme.ContentPage
      t={t}
      view={{
        title: entry.title,
        // The preview shows no cover: the text's opening picture may be its largest
        html: withPictures(entry.html, entry.images, { cover: false }),
        publishedAt: entry.published_at,
        breadcrumbs: [],
        notice: t("preview.notice"),
        ...postTerms(entry),
      }}
    />
  )
}
