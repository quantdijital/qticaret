import { zodResolver } from "@hookform/resolvers/zod"
import {
  CP_APPEARANCE_DEFAULTS,
  CP_SIDEBAR_MODES,
  CP_THEME_DENSITIES,
  CP_THEME_MODES,
  CP_THEME_RADII,
  CP_THEME_SIDEBARS,
  CP_THEME_SURFACES,
  cpAppearanceSettingsSchema,
} from "@qticaret/types/control-plane"
import type { CpAppearanceImageKind, CpAppearanceSettings } from "@qticaret/types/control-plane"
import { useEffect, useMemo } from "react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { spanOf } from "@qticaret/admin-ui/lib/page-spans"
import { Button } from "@qticaret/admin-ui/ui/button"
import { resolveTheme } from "@qticaret/admin-ui/theme"
import { useSaveAppearance } from "@/features/appearance/api"
import { errorText } from "@/lib/errors"
import { previewAppearance, toAppearance } from "@/lib/theme"
import { BrandColorField, ChoiceField } from "./appearance-fields"
import { ImageField } from "./image-field"
import { ThemePreview } from "./theme-preview"

const HEX = /^#[0-9a-f]{6}$/
const IMAGES: { kind: CpAppearanceImageKind; field: keyof CpAppearanceSettings }[] = [
  { kind: "logo_light", field: "logo_light_id" },
  { kind: "logo_dark", field: "logo_dark_id" },
  { kind: "favicon", field: "favicon_id" },
]

/**
 * The control plane's look (adr/0061 Ek 2026-12-10), the shop panel's
 * appearance form mirrored: colours and the menu and layout side by side,
 * the logos and the site icon beside the panel in miniature. Every change
 * repaints the whole panel at once; leaving without saving paints the
 * saved look back. The owner changes it; everyone else sees it.
 */
export function AppearanceForm({
  saved,
  canEdit,
}: {
  saved: CpAppearanceSettings
  canEdit: boolean
}) {
  const { t } = useTranslation()
  const save = useSaveAppearance()
  const form = useForm<CpAppearanceSettings>({
    resolver: zodResolver(cpAppearanceSettingsSchema),
    defaultValues: saved,
  })
  // `useWatch`, not `form.watch()`: the React Compiler can follow it
  const watched = useWatch({ control: form.control })
  // One value per content, so the preview repaints only on a real change
  const watchedKey = JSON.stringify(watched)
  const values = useMemo<CpAppearanceSettings>(
    () => ({ ...saved, ...(JSON.parse(watchedKey) as Partial<CpAppearanceSettings>) }),
    [saved, watchedKey]
  )
  const colorValid = HEX.test(values.brand_color)
  const adjusted = useMemo(
    () => (colorValid ? resolveTheme(toAppearance(values), "light").brandAdjusted : false),
    [colorValid, values]
  )
  const { isDirty } = form.formState
  const atDefaults = (Object.keys(CP_APPEARANCE_DEFAULTS) as (keyof CpAppearanceSettings)[]).every(
    (key) => values[key] === CP_APPEARANCE_DEFAULTS[key]
  )

  // Preview: the panel follows the form; the saved look returns on leaving
  useEffect(() => {
    if (colorValid) {
      previewAppearance(values)
    }
  }, [colorValid, values])
  useEffect(
    () => () => {
      previewAppearance(null)
    },
    []
  )

  const submit = form.handleSubmit((submitted) => {
    save.mutate(submitted, {
      onSuccess: (answer) => {
        form.reset(answer.appearance)
        toast.success(t("appearance.saved"))
      },
      onError: (failure) => {
        toast.error(errorText(t, failure))
      },
    })
  })

  const disabled = !canEdit || save.isPending
  return (
    <form
      className="flex flex-col gap-[var(--grid-gap)]"
      onSubmit={(event) => {
        void submit(event)
      }}
    >
      <PageHeader
        title={t("appearance.title")}
        description={canEdit ? t("appearance.text") : t("appearance.readOnly")}
        action={
          canEdit ? (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={atDefaults || save.isPending}
                onClick={() => {
                  // The defaults in the form, the saved look still what "dirty" is measured against
                  form.reset(CP_APPEARANCE_DEFAULTS, { keepDefaultValues: true })
                }}
              >
                {t("appearance.defaults")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!isDirty || save.isPending}
                onClick={() => {
                  form.reset(saved)
                }}
              >
                {t("appearance.reset")}
              </Button>
              <Button type="submit" disabled={!isDirty || !colorValid || save.isPending}>
                {t("common.save")}
              </Button>
            </>
          ) : undefined
        }
      />
      <PageGrid>
        <SectionCard
          title={t("appearance.colors")}
          description={t("appearance.colorsHint")}
          className={spanOf(6)}
        >
          {/* Side by side the two cards are one height: what is left spreads between the choices */}
          <div className="flex flex-1 flex-col justify-between gap-6">
            <BrandColorField
              control={form.control}
              setValue={form.setValue}
              color={values.brand_color}
              colorValid={colorValid}
              adjusted={adjusted}
              disabled={disabled}
            />
            <ChoiceField
              name="surface"
              control={form.control}
              options={CP_THEME_SURFACES}
              disabled={disabled}
            />
            <ChoiceField
              name="mode"
              control={form.control}
              options={CP_THEME_MODES}
              disabled={disabled}
            />
          </div>
        </SectionCard>
        <SectionCard
          title={t("appearance.layout")}
          description={t("appearance.layoutHint")}
          className={spanOf(6)}
        >
          <div className="flex flex-1 flex-col justify-between gap-6">
            <ChoiceField
              name="sidebar"
              control={form.control}
              options={CP_THEME_SIDEBARS}
              disabled={disabled}
            />
            <ChoiceField
              name="sidebar_mode"
              control={form.control}
              options={CP_SIDEBAR_MODES}
              disabled={disabled}
            />
            <ChoiceField
              name="radius"
              control={form.control}
              options={CP_THEME_RADII}
              disabled={disabled}
            />
            <ChoiceField
              name="density"
              control={form.control}
              options={CP_THEME_DENSITIES}
              disabled={disabled}
            />
          </div>
        </SectionCard>
        <SectionCard
          title={t("appearance.logos")}
          description={t("appearance.logosHint")}
          className={spanOf(5)}
        >
          {/* One list, three equal rows sharing the card's height (as tall as the preview beside it) */}
          <div className="@container -my-4 flex flex-1 flex-col divide-y">
            {IMAGES.map(({ kind, field }) => (
              <Controller
                key={kind}
                control={form.control}
                name={field}
                render={({ field: control }) => (
                  <ImageField
                    kind={kind}
                    value={control.value}
                    disabled={disabled}
                    onChange={(id) => {
                      control.onChange(id)
                    }}
                  />
                )}
              />
            ))}
          </div>
        </SectionCard>
        <SectionCard
          title={t("appearance.preview")}
          description={t("appearance.previewHint")}
          className={spanOf(7)}
        >
          <ThemePreview />
        </SectionCard>
      </PageGrid>
    </form>
  )
}
