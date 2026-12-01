import { useQuery } from "@tanstack/react-query"
import { ChevronDown, Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { sectionQuery, useSaveSection } from "@/features/settings/api/sections"
import { errorText } from "@/lib/errors"
import { DEFAULT_EMAIL_COLOR, EMAIL_FONTS, HEX_COLOR, brandToSave } from "./brand"
import type { EmailDesignSettings, EmailFont } from "./brand"

const D = "bulkMessages.design.brand"

function BrandForm({ stored, onDone }: { stored: EmailDesignSettings; onDone: () => void }) {
  const { t } = useTranslation()
  const save = useSaveSection<EmailDesignSettings>("email_design")
  const [values, setValues] = useState(stored)
  const set = (patch: Partial<EmailDesignSettings>) => {
    setValues((current) => ({ ...current, ...patch }))
  }
  const colorBad = values.color !== null && !HEX_COLOR.test(values.color)
  const dirty = JSON.stringify(values) !== JSON.stringify(stored)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate(brandToSave(values), {
          onSuccess: () => {
            toast.success(t(`${D}.saved`))
            onDone()
          },
          onError: (failure) => toast.error(errorText(t, failure)),
        })
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t(`${D}.color`)} htmlFor="email-brand-color" hint={t(`${D}.colorHint`)}>
          <div className="flex items-center gap-3">
            <Switch
              checked={values.color !== null}
              aria-label={t(`${D}.ownColor`)}
              onCheckedChange={(on) => {
                set({ color: on ? DEFAULT_EMAIL_COLOR : null })
              }}
            />
            {values.color !== null ? (
              <Input
                id="email-brand-color"
                value={values.color}
                maxLength={7}
                placeholder={t(`${D}.examples.color`)}
                className="w-32 font-mono"
                aria-invalid={colorBad ? true : undefined}
                onChange={(event) => {
                  set({ color: event.target.value.trim() })
                }}
              />
            ) : (
              <span className="text-[13px] text-muted-foreground">{t(`${D}.shopColor`)}</span>
            )}
          </div>
        </Field>
        <Field label={t(`${D}.font`)} htmlFor="email-brand-font">
          <Select
            value={values.font}
            onValueChange={(font) => {
              set({ font: font as EmailFont })
            }}
          >
            <SelectTrigger id="email-brand-font" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EMAIL_FONTS.map((font) => (
                <SelectItem key={font} value={font}>
                  {t(`${D}.fonts.${font}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch
          checked={values.show_logo}
          onCheckedChange={(on) => {
            set({ show_logo: on })
          }}
        />
        {t(`${D}.showLogo`)}
      </label>
      <Field label={t(`${D}.footer`)} htmlFor="email-brand-footer" hint={t(`${D}.footerHint`)}>
        <Input
          id="email-brand-footer"
          value={values.footer_text ?? ""}
          maxLength={300}
          placeholder={t(`${D}.examples.footer`)}
          onChange={(event) => {
            set({ footer_text: event.target.value === "" ? null : event.target.value })
          }}
        />
      </Field>
      <fieldset className="flex flex-col gap-2 border-t pt-3">
        <legend className="text-sm font-medium">{t(`${D}.advanced`)}</legend>
        <label className="flex items-start gap-3 text-sm">
          <Switch
            checked={values.allow_html_block}
            onCheckedChange={(on) => {
              set({ allow_html_block: on })
            }}
          />
          <span className="flex flex-col">
            {t(`${D}.allowHtml`)}
            <span className="text-xs text-muted-foreground">{t(`${D}.allowHtmlHint`)}</span>
          </span>
        </label>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="cancel"
          disabled={save.isPending}
          onClick={() => {
            setValues(stored)
            onDone()
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={!dirty || colorBad || save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null}
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}

/**
 * "Marka ayarları" under the block editor, folded (an advanced choice,
 * made once): applies to every block e-mail the shop sends, saved on its
 * own, apart from the campaign.
 */
export function BrandSettings() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const query = useQuery({ ...sectionQuery<EmailDesignSettings>("email_design"), enabled: open })
  return (
    <section className="rounded-md border">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium"
        onClick={() => {
          setOpen(!open)
        }}
      >
        <span className="flex flex-col">
          {t(`${D}.title`)}
          <span className="text-xs font-normal text-muted-foreground">{t(`${D}.hint`)}</span>
        </span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="border-t px-4 py-4">
          {query.data ? (
            <BrandForm
              stored={query.data.values}
              onDone={() => {
                setOpen(false)
              }}
            />
          ) : query.isError ? (
            <p className="text-sm text-destructive-text">{errorText(t, query.error)}</p>
          ) : (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
        </div>
      ) : null}
    </section>
  )
}
