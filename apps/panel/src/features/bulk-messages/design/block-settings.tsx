import { useTranslation } from "react-i18next"
import { MediaField } from "@/components/patterns/media-field"
import { RichEditor } from "@/features/content/editor/rich-editor"
import { useNameToken } from "@/features/bulk-messages/editor/name-token"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"
import { DESIGN_LIMITS, blockProblem } from "./model"
import type { DesignBlock } from "./model"
import { Choice, Note, TextField } from "./fields"
import { HtmlField } from "./html-field"
import { CouponPicker, ProductsPicker } from "./pickers"

const D = "bulkMessages.design"

/**
 * The selected block's settings (docs/27 M3): its words, link, picture or
 * picks, and the few choices it has (alignment, size, columns). The
 * shop-wide look (colour, font, logo) is the brand settings' own.
 */
export function BlockSettings({
  block,
  onChange,
  tokens,
  shopDetails = true,
  transactional = false,
}: {
  block: DesignBlock
  onChange: (next: DesignBlock) => void
  /** The `{belirteç}`s the text offers besides the shop's; none: a campaign's `{ad}`. */
  tokens?: ExtraToken[] | undefined
  /** Whether the shop's details are offered (an order e-mail offers its own tokens only). */
  shopDetails?: boolean
  /** An order e-mail: its footer says why the message came, with no unsubscribe link. */
  transactional?: boolean
}) {
  const { t } = useTranslation()
  const name = useNameToken()
  const extra = tokens ?? name
  const problem = blockProblem(block)
  const error = (key: string) => (problem === key ? t(`${D}.problems.${key}`) : undefined)
  const align = (value: "left" | "center", set: (next: "left" | "center") => void) => (
    <Choice
      label={t(`${D}.fields.align`)}
      value={value}
      options={[
        { value: "left", label: t(`${D}.align.left`) },
        { value: "center", label: t(`${D}.align.center`) },
      ]}
      onChange={set}
    />
  )
  switch (block.kind) {
    case "header":
      return (
        <div className="flex flex-col gap-4">
          <Note>{t(`${D}.notes.header`)}</Note>
          {align(block.align, (next) => {
            onChange({ ...block, align: next })
          })}
        </div>
      )
    case "heading":
      return (
        <div className="flex flex-col gap-4">
          <TextField
            id="design-heading"
            placeholder={t(`${D}.examples.heading`)}
            label={t(`${D}.fields.heading`)}
            hint={t(`${D}.fields.tokensHint`)}
            value={block.text}
            max={DESIGN_LIMITS.heading}
            error={error("heading")}
            onChange={(text) => {
              onChange({ ...block, text })
            }}
          />
          <Choice
            label={t(`${D}.fields.level`)}
            value={String(block.level) as "1" | "2"}
            options={[
              { value: "1", label: t(`${D}.level.1`) },
              { value: "2", label: t(`${D}.level.2`) },
            ]}
            onChange={(next) => {
              onChange({ ...block, level: next === "2" ? 2 : 1 })
            }}
          />
          {align(block.align, (next) => {
            onChange({ ...block, align: next })
          })}
        </div>
      )
    case "text":
      return (
        <RichEditor
          value={block.doc}
          onChange={(doc) => {
            onChange({ ...block, doc })
          }}
          label={t(`${D}.kinds.text`)}
          bare
          short
          shopTokens
          shopDetails={shopDetails}
          extraTokens={extra}
        />
      )
    case "image":
      return (
        <MediaField
          id="design-image"
          label={t(`${D}.fields.image`)}
          value={block.src || null}
          onChange={(asset) => {
            onChange({
              ...block,
              src: asset?.url ?? "",
              alt: block.alt.trim() === "" && asset?.alt ? asset.alt : block.alt,
            })
          }}
        >
          <TextField
            id="design-image-alt"
            placeholder={t(`${D}.examples.alt`)}
            label={t(`${D}.fields.alt`)}
            hint={t(`${D}.fields.altHint`)}
            value={block.alt}
            max={DESIGN_LIMITS.alt}
            error={error("altMissing")}
            onChange={(alt) => {
              onChange({ ...block, alt })
            }}
          />
          <TextField
            id="design-image-link"
            placeholder={t(`${D}.examples.imageLink`)}
            label={t(`${D}.fields.imageLink`)}
            hint={t(`${D}.fields.linkHint`)}
            value={block.href ?? ""}
            max={2048}
            onChange={(href) => {
              onChange({ ...block, href: href.trim() === "" ? null : href.trim() })
            }}
          />
        </MediaField>
      )
    case "button":
      return (
        <div className="flex flex-col gap-4">
          <TextField
            id="design-button-label"
            placeholder={t(`${D}.examples.label`)}
            label={t(`${D}.fields.label`)}
            value={block.label}
            max={DESIGN_LIMITS.label}
            error={error("label")}
            onChange={(label) => {
              onChange({ ...block, label })
            }}
          />
          <TextField
            id="design-button-link"
            placeholder={t(`${D}.examples.link`)}
            label={t(`${D}.fields.link`)}
            hint={t(`${D}.fields.linkHint`)}
            value={block.href}
            max={2048}
            error={error("link")}
            onChange={(href) => {
              onChange({ ...block, href: href.trim() })
            }}
          />
          {align(block.align, (next) => {
            onChange({ ...block, align: next })
          })}
        </div>
      )
    case "products":
      return (
        <div className="flex flex-col gap-4">
          <ProductsPicker
            ids={block.product_ids}
            onChange={(ids) => {
              onChange({ ...block, product_ids: ids })
            }}
          />
          <Choice
            label={t(`${D}.fields.columns`)}
            value={String(block.columns) as "1" | "2" | "3"}
            options={(["1", "2", "3"] as const).map((value) => ({ value, label: value }))}
            onChange={(next) => {
              onChange({ ...block, columns: Number(next) as 1 | 2 | 3 })
            }}
          />
          <Note>{t(`${D}.notes.products`)}</Note>
        </div>
      )
    case "coupon":
      return (
        <div className="flex flex-col gap-4">
          <CouponPicker
            id={block.promotion_id}
            onChange={(id) => {
              onChange({ ...block, promotion_id: id })
            }}
          />
          <TextField
            id="design-coupon-title"
            placeholder={t(`${D}.examples.couponTitle`)}
            label={t(`${D}.fields.couponTitle`)}
            value={block.title ?? ""}
            max={DESIGN_LIMITS.couponText}
            onChange={(text) => {
              onChange({ ...block, title: text === "" ? null : text })
            }}
          />
          <TextField
            id="design-coupon-note"
            placeholder={t(`${D}.examples.couponNote`)}
            label={t(`${D}.fields.couponNote`)}
            value={block.note ?? ""}
            max={DESIGN_LIMITS.couponText}
            onChange={(text) => {
              onChange({ ...block, note: text === "" ? null : text })
            }}
          />
        </div>
      )
    case "spacer":
      return (
        <Choice
          label={t(`${D}.fields.size`)}
          value={block.size}
          options={(["s", "m", "l"] as const).map((value) => ({
            value,
            label: t(`${D}.size.${value}`),
          }))}
          onChange={(size) => {
            onChange({ ...block, size })
          }}
        />
      )
    case "social":
      return (
        <div className="flex flex-col gap-4">
          <Note>{t(`${D}.notes.social`)}</Note>
          {align(block.align, (next) => {
            onChange({ ...block, align: next })
          })}
        </div>
      )
    case "html":
      return <HtmlField block={block} onChange={onChange} />
    case "divider":
      return <Note>{t(`${D}.notes.divider`)}</Note>
    case "footer":
      return (
        <Note>{t(transactional ? `${D}.notes.footerTransactional` : `${D}.notes.footer`)}</Note>
      )
    case "system":
      return <Note>{t(`${D}.notes.system`)}</Note>
  }
}
