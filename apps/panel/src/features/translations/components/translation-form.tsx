import { useQueries, useQuery } from "@tanstack/react-query"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { CardForm } from "@qticaret/admin-ui/patterns/card-form"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import {
  SEO_TRANSLATED_FIELDS,
  coreTranslationQuery,
  localeSlugsQuery,
  rowTranslationQuery,
  seoTranslationQuery,
  useRefreshTranslations,
} from "@/features/translations/api"
import type { LocaleSlug } from "@/features/translations/api"
import {
  ApprovedSwitch,
  TranslationFieldInput,
} from "@/features/translations/components/translation-inputs"
import { changed, fieldKey, rowStored, writeTranslation } from "@/features/translations/save"
import type { PartStored } from "@/features/translations/save"
import { titleFieldOf } from "@/features/translations/screens"
import type { TranslationScreen } from "@/features/translations/screens"
import { toSlug as slugSuggestion } from "@/lib/slug"
import { errorText } from "@/lib/errors"

interface FormProps {
  screen: TranslationScreen
  id: string
  locale: string
  /** The Turkish values by field name, shown under each input. */
  reference: Readonly<Record<string, unknown>>
}

/**
 * A record's texts in one storefront language (docs/24 §3 C6): only the
 * fields that change by language, each with its Turkish beneath, then the
 * language's slug (suggested from its title) and its search appearance;
 * one save writes every store. Structure (price, stock, pictures,
 * relations) is the Turkish form's.
 */
export function TranslationForm(props: FormProps) {
  const { screen, id, locale } = props
  const parts = useQueries({
    queries: screen.parts.map((part) =>
      part.kind === "core"
        ? coreTranslationQuery(part.reference, id, locale)
        : rowTranslationQuery(part.url(id), locale)
    ),
  })
  const seo = useQuery(seoTranslationQuery(screen.type, id, locale))
  const slugs = useQuery(localeSlugsQuery(screen.type, id))
  const failed = [...parts, seo, slugs].find((query) => query.isError)
  const { t } = useTranslation()
  if (failed) {
    return <p className="text-sm text-destructive-text">{errorText(t, failed.error)}</p>
  }
  if (parts.some((query) => !query.isSuccess) || !seo.data || !slugs.data) {
    return <Skeleton className="h-72 w-full rounded-lg" />
  }
  const stored: PartStored[] = screen.parts.map((part, index) => {
    const data = parts[index]?.data
    if (part.kind === "core") {
      const core = data as { id: string; translations: Record<string, unknown> | null } | null
      return { kind: "core", id: core?.id ?? null, values: core?.translations ?? {} }
    }
    return rowStored(data as Parameters<typeof rowStored>[0])
  })
  return (
    <LoadedForm
      {...props}
      stored={stored}
      seo={seo.data.seo}
      slug={slugs.data.slugs[locale] ?? null}
    />
  )
}

function LoadedForm({
  screen,
  id,
  locale,
  reference,
  stored,
  seo,
  slug,
}: FormProps & {
  stored: PartStored[]
  seo: Record<string, string | null>
  slug: LocaleSlug | null
}) {
  const { t } = useTranslation()
  const refresh = useRefreshTranslations()
  const slugId = useId()
  const language = t(`translations.languageNames.${locale}`)
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [seoDraft, setSeoDraft] = useState<Record<string, string | null>>({})
  const [slugDraft, setSlugDraft] = useState<string | null>(null)
  const rowStates = stored.flatMap((part) => (part.kind === "row" && part.exists ? [part] : []))
  const storedApproved = rowStates.every((part) => part.status === "approved")
  const [approved, setApproved] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  const valueOf = (index: number, key: string) => {
    const typed = fieldKey(index, key)
    return typed in draft ? draft[typed] : stored[index]?.values[key]
  }
  const fieldsDirty = screen.parts.some((part, index) =>
    part.fields.some((field) => {
      const key = fieldKey(index, field.key)
      return key in draft && changed(stored[index]?.values[field.key], draft[key])
    })
  )
  const seoDirty = Object.entries(seoDraft).some(
    ([key, value]) => (seo[key] ?? "") !== (value ?? "")
  )
  const slugDirty = slugDraft !== null && slugDraft.trim() !== (slug?.slug ?? "")
  const approvedDirty = approved !== null && approved !== storedApproved
  const dirty = fieldsDirty || seoDirty || slugDirty || approvedDirty

  const reset = () => {
    setDraft({})
    setSeoDraft({})
    setSlugDraft(null)
    setApproved(null)
  }
  const titleKey = titleFieldOf(screen)
  const title = valueOf(0, titleKey)

  return (
    <CardForm
      title={t("translations.form.title", { language })}
      description={t("translations.form.hint", { language })}
      dirty={dirty}
      saving={saving}
      onReset={reset}
      onSubmit={() => {
        setSaving(true)
        writeTranslation({
          type: screen.type,
          id,
          locale,
          parts: screen.parts,
          stored,
          draft,
          status: (approved ?? storedApproved) ? "approved" : "draft",
          seo: Object.fromEntries(
            Object.entries(seoDraft)
              .filter(([key, value]) => (seo[key] ?? "") !== (value ?? ""))
              .map(([key, value]) => [key, value === "" ? null : value])
          ),
          slug: slugDirty ? slugDraft : null,
        })
          .then(async () => {
            await refresh()
            reset()
            toast.success(t("translations.form.saved"))
          })
          .catch((failure: unknown) => {
            toast.error(errorText(t, failure))
          })
          .finally(() => {
            setSaving(false)
          })
      }}
    >
      {screen.parts.map((part, index) =>
        part.fields.map((field) => (
          <TranslationFieldInput
            key={fieldKey(index, field.key)}
            field={field}
            value={valueOf(index, field.key)}
            reference={reference[field.key]}
            onChange={(value) => {
              setDraft((current) => ({ ...current, [fieldKey(index, field.key)]: value }))
            }}
          />
        ))
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={slugId}>{t("translations.fields.slug")}</Label>
        <div className="flex gap-2">
          <Input
            id={slugId}
            aria-describedby={`${slugId}-hint`}
            placeholder={t("translations.form.slugExample")}
            value={slugDraft ?? slug?.slug ?? ""}
            onChange={(event) => {
              setSlugDraft(event.target.value)
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={typeof title !== "string" || slugSuggestion(title) === ""}
            onClick={() => {
              setSlugDraft(slugSuggestion(typeof title === "string" ? title : ""))
            }}
          >
            {t("translations.form.suggestSlug")}
          </Button>
        </div>
        <p id={`${slugId}-hint`} className="text-xs text-muted-foreground">
          {slug
            ? t("translations.form.slugUrl", { url: slug.url })
            : t("translations.form.slugNone")}
        </p>
      </div>
      <fieldset className="flex flex-col gap-4 border-t pt-4">
        <legend className="mb-2 text-sm font-medium">{t("translations.form.seo")}</legend>
        {SEO_TRANSLATED_FIELDS.map((key) => (
          <SeoInput
            key={key}
            name={key}
            value={key in seoDraft ? (seoDraft[key] ?? "") : (seo[key] ?? "")}
            onChange={(value) => {
              setSeoDraft((current) => ({ ...current, [key]: value }))
            }}
          />
        ))}
      </fieldset>
      <ApprovedSwitch checked={approved ?? storedApproved} onChange={setApproved} />
    </CardForm>
  )
}

function SeoInput({
  name,
  value,
  onChange,
}: {
  name: string
  value: string
  onChange: (value: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t(`translations.fields.${name}`)}</Label>
      <Input
        placeholder={t("translations.form.example")}
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </div>
  )
}
