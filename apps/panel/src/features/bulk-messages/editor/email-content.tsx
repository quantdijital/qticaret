import { Copy, LayoutTemplate } from "lucide-react"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { useState } from "react"
import { Controller, useWatch } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Input } from "@qticaret/admin-ui/ui/input"
import { RichEditor } from "@/features/content/editor/rich-editor"
import { LIMITS, isEmptyBody, productCardCount } from "@/features/bulk-messages/form"
import { DesignEditor } from "@/features/bulk-messages/design/design-editor"
import { campaignBlockAi } from "@/features/bulk-messages/design/block-ai-target"
import { DESIGN_LIMITS, designProductCount, isDesign } from "@/features/bulk-messages/design/model"
import { StarterGallery } from "@/features/bulk-messages/design/starter-gallery"
import { starterDesign } from "@/features/bulk-messages/design/templates"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { CampaignLocale, EditorValues } from "@/features/bulk-messages/form"
import type { LiveRenderState } from "@/features/bulk-messages/design/use-live-render"
import { TokenSlot } from "@/features/settings/components/shop-token-menu"
import type { ExtraToken } from "@/features/settings/components/shop-token-menu"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { EmailAi } from "./email-ai"
import { EmailLanguage } from "./email-language"
import { useNameToken } from "./name-token"

const F = "bulkMessages.fields"

/** A document's error is the field's own: its parts carry none (JSONContent is open-ended). */
const messageOf = (error: unknown): string | undefined => {
  const message = (error as { message?: unknown } | undefined)?.message
  return typeof message === "string" ? message : undefined
}

type LinePath = "subject" | "preheader" | "translations.en.subject" | "translations.en.preheader"

function LineField({
  form,
  field,
  locale,
  max,
  extra,
}: {
  form: UseFormReturn<EditorValues>
  field: "subject" | "preheader"
  locale: CampaignLocale
  max: number
  extra: ExtraToken[]
}) {
  const { t } = useTranslation()
  const name: LinePath = locale === "en" ? `translations.en.${field}` : field
  const value = useWatch({ control: form.control, name })
  const error = form.getFieldState(name, form.formState).error?.message
  const id = locale === "en" ? `bulk-en-${field}` : `bulk-${field}`
  return (
    <Field
      label={t(`${F}.${field}`)}
      htmlFor={id}
      hint={t(`${F}.${field}Hint`)}
      error={error ? t(error, { limit: formatCount(max) }) : undefined}
      required={field === "subject" && locale === "tr"}
    >
      <TokenSlot
        fieldId={id}
        extra={extra}
        onInsert={(text) => {
          form.setValue(name, text, { shouldDirty: true, shouldValidate: true })
        }}
      >
        <CountedField count={value.length} max={max} beside>
          <Input
            placeholder={t(`bulkMessages.placeholders.${field}`)}
            id={id}
            maxLength={max}
            className="pr-9"
            aria-invalid={error ? true : undefined}
            {...form.register(name)}
          />
        </CountedField>
      </TokenSlot>
    </Field>
  )
}

/** The e-mail's languages: the ones the shop turned on, the one being written, and its change. */
export interface EmailLanguages {
  locales: readonly StorefrontExtraLocale[]
  locale: CampaignLocale
  onLocale: (locale: CampaignLocale) => void
}

/**
 * An e-mail (adr/0050 §4): its subject (120), the preview line the inbox
 * shows after it, and a body written as a page is, the server drawing it
 * as e-mail: headings, paragraphs, lists, links, buttons, the media
 * library's images and up to four product cards. "Yapay zekâ ile öner"
 * beside the subject offers its words (adr/0074 §5 madde 6). With a
 * storefront language on, the same fields in English (docs/27 M3).
 */
export function EmailContent({
  form,
  ai,
  language,
  canvas,
}: {
  form: UseFormReturn<EditorValues>
  /** The saved campaign the words are asked for; none: no "Yapay zekâ ile öner". */
  ai?: { campaignId: string; dirty: boolean } | null | undefined
  language?: EmailLanguages | undefined
  /** The block e-mail's live drawing and the page's save, for the canvas (docs/27 M3). */
  canvas?: { live: LiveRenderState; onSave: () => void; saving: boolean } | undefined
}) {
  const { t } = useTranslation()
  const extra = useNameToken()
  const locale = language?.locale ?? "tr"
  const bodyPath = locale === "en" ? "translations.en.body" : "body"
  const body = useWatch({ control: form.control, name: bodyPath })
  const design = isDesign(body) ? body : null
  const cards = design ? designProductCount(design) : productCardCount(body)
  const max = design ? DESIGN_LIMITS.products : LIMITS.productCards
  const bodyError = messageOf(form.getFieldState(bodyPath, form.formState).error)
  const [gallery, setGallery] = useState(false)
  // A copy starts the editors again with the Turkish body in them
  const [copies, setCopies] = useState(0)
  const turkish = useWatch({ control: form.control, name: "body" })
  const canCopy = locale === "en" && isEmptyBody(body) && !isEmptyBody(turkish)
  return (
    <SectionCard
      title={t("bulkMessages.content.emailTitle")}
      description={t("bulkMessages.content.emailHint")}
      action={
        // A written body asks for the whole e-mail; a block e-mail asks per heading or text
        // block (dev); both only in Turkish, the source language
        ai && !design && locale === "tr" ? (
          <EmailAi form={form} campaignId={ai.campaignId} dirty={ai.dirty} />
        ) : undefined
      }
    >
      <div className="flex flex-col gap-5">
        {language && language.locales.length > 0 ? (
          <EmailLanguage
            form={form}
            locales={language.locales}
            locale={locale}
            onLocale={language.onLocale}
            campaignId={ai?.campaignId ?? null}
          />
        ) : null}
        {/* Each language its own fields: the editors start again on a change */}
        <div key={`${locale}:${String(copies)}`} className="flex flex-col gap-5">
          <div className="grid items-start gap-5 md:grid-cols-2">
            <LineField
              form={form}
              field="subject"
              locale={locale}
              max={LIMITS.subject}
              extra={extra}
            />
            <LineField
              form={form}
              field="preheader"
              locale={locale}
              max={LIMITS.preheader}
              extra={extra}
            />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span id="bulk-body-label" className="text-sm font-medium">
                {t(`${F}.body`)}
                {locale === "tr" ? <span className="ml-0.5 text-destructive-text">*</span> : null}
              </span>
              <div className="flex flex-wrap gap-2">
                {canCopy ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    title={t("bulkMessages.language.copyHint")}
                    onClick={() => {
                      // The Turkish layout and words to write over; saved only when a person saves
                      form.setValue(bodyPath, structuredClone(turkish), {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                      setCopies((count) => count + 1)
                    }}
                  >
                    <Copy />
                    {t("bulkMessages.language.copy")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setGallery(true)
                  }}
                >
                  <LayoutTemplate />
                  {t(design ? "bulkMessages.design.restart" : "bulkMessages.design.start")}
                </Button>
              </div>
            </div>
            <div>
              <Controller
                control={form.control}
                name={bodyPath}
                render={({ field }) =>
                  isDesign(field.value) ? (
                    <DesignEditor
                      value={field.value}
                      onChange={field.onChange}
                      ai={locale === "tr" && ai ? campaignBlockAi(ai.campaignId, ai.dirty) : null}
                      live={canvas?.live ?? null}
                      subject={form.getValues(
                        locale === "en" ? "translations.en.subject" : "subject"
                      )}
                      onSave={canvas?.onSave}
                      saving={canvas?.saving ?? false}
                    />
                  ) : (
                    <RichEditor
                      value={field.value}
                      onChange={field.onChange}
                      label={t(`${F}.body`)}
                      shopTokens
                      extraTokens={extra}
                    />
                  )
                }
              />
            </div>
            {bodyError ? (
              <p role="alert" className="text-xs text-destructive-text">
                {t(bodyError, { max })}
              </p>
            ) : (
              <p
                className={cn(
                  "text-xs text-muted-foreground",
                  cards > max && "text-destructive-text"
                )}
              >
                {t(design ? "bulkMessages.design.productsCount" : `${F}.bodyHint`, {
                  count: cards,
                  max,
                })}
              </p>
            )}
          </div>
        </div>
        <StarterGallery
          open={gallery}
          onOpenChange={setGallery}
          replaces={!isEmptyBody(body)}
          onPick={(starter) => {
            form.setValue(bodyPath, starterDesign(starter, t), {
              shouldDirty: true,
              shouldValidate: true,
            })
          }}
        />
      </div>
    </SectionCard>
  )
}
