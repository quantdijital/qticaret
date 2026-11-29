import { useQuery } from "@tanstack/react-query"
import { TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Badge } from "@qticaret/admin-ui/ui/badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { menuTextsQuery, useSaveMenuTexts } from "@/features/storefront/api/menu-texts"
import type { MenuTextLink, MenuTexts } from "@/features/storefront/api/menu-texts"
import { MENU_LIMITS } from "@/features/storefront/api/menus"
import { errorText } from "@/lib/errors"
import { bodyOf, flatLinks, missingWords, wordsOf } from "./menu-words"
import type { MenuWords } from "./menu-words"

const T = "storefront.translations"
const M = "storefront.menus"

/**
 * A menu's words in another storefront language (adr/0089 Ek C5): its
 * heading (a footer column's) and each link's label, an address link's
 * address too, the Turkish beside each. The links themselves (what they
 * open, their order) are edited in Turkish only. A link without its words
 * is not shown in the language, nor a record without an address there.
 * Saved with "Kaydet", live at once as the menu's own save.
 */
export function MenuTextsEditor({ locale, menuId }: { locale: string; menuId: string }) {
  const { t } = useTranslation()
  const query = useQuery(menuTextsQuery(locale))
  const menu = query.data?.find((each) => each.id === menuId) ?? null
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  if (query.isPending) {
    return <Skeleton className="h-96 rounded-lg" />
  }
  return menu ? <MenuWordsForm key={`${menu.id}-${locale}`} locale={locale} menu={menu} /> : null
}

function MenuWordsForm({ locale, menu }: { locale: string; menu: MenuTexts }) {
  const { t } = useTranslation()
  const save = useSaveMenuTexts(locale)
  const saved = wordsOf(menu)
  const [words, setWords] = useState<MenuWords>(saved)
  const savedKey = JSON.stringify(saved)
  // The words as last saved: a newer save (the server's answer) replaces the form
  // (adjusted while drawing, as React has a prop change followed)
  const [base, setBase] = useState(savedKey)
  if (savedKey !== base) {
    setBase(savedKey)
    setWords(saved)
  }
  const changed = JSON.stringify(words) !== savedKey
  const missing = missingWords(menu, words)
  const language = t(`${T}.name.${locale}`)
  const sourceOf = (link: MenuTextLink) =>
    link.source_label ?? (link.kind === "system" ? t(`${M}.system.${link.target ?? ""}`) : "")
  const setLink = (path: string, field: "label" | "url", value: string) => {
    setWords((current) => ({
      ...current,
      links: {
        ...current.links,
        [path]: { label: "", url: "", ...current.links[path], [field]: value },
      },
    }))
  }
  return (
    <SectionCard
      title={t(`${T}.menuTitle`, { title: menu.title, language })}
      action={
        missing > 0 ? (
          <Badge variant="outline">{t(`${T}.missing`, { count: missing })}</Badge>
        ) : (
          <Badge variant="secondary">{t(`${T}.complete`)}</Badge>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-[13px] text-muted-foreground">{t(`${T}.menuHint`, { language })}</p>
        {menu.needs_title ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`menu-title-${menu.id}`}>{t(`${T}.menuHeading`)}</Label>
            <Input
              id={`menu-title-${menu.id}`}
              placeholder={menu.title}
              maxLength={MENU_LIMITS.title}
              value={words.title}
              onChange={(event) => {
                setWords((current) => ({ ...current, title: event.target.value }))
              }}
            />
            <p className="text-xs text-muted-foreground">
              {t(`${T}.source`)} {menu.title}
            </p>
          </div>
        ) : null}
        {menu.links.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(`${T}.noLinks`)}</p>
        ) : (
          <ul className="flex flex-col gap-4" aria-label={t(`${M}.editor.links`)}>
            {flatLinks(menu.links).map(({ path, link, child }) => {
              const source = sourceOf(link)
              const word = words.links[path] ?? { label: "", url: "" }
              return (
                <li
                  key={path}
                  className={cn("flex flex-col gap-1.5", child && "ml-6 border-l pl-4")}
                >
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="min-w-0 break-words">
                      <span className="text-muted-foreground">{t(`${T}.source`)} </span>
                      {source || "—"}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t(`${M}.kinds.${link.kind}`)}
                    </span>
                  </div>
                  <Input
                    aria-label={t(`${T}.linkLabel`, { source, language })}
                    placeholder={source}
                    maxLength={MENU_LIMITS.label}
                    value={word.label}
                    onChange={(event) => {
                      setLink(path, "label", event.target.value)
                    }}
                  />
                  {link.needs_url ? (
                    <Input
                      aria-label={t(`${T}.linkUrl`, { source, language })}
                      placeholder={link.source_url ?? ""}
                      inputMode="url"
                      value={word.url}
                      onChange={(event) => {
                        setLink(path, "url", event.target.value)
                      }}
                    />
                  ) : null}
                  {!link.needs_label ? (
                    <p className="text-xs text-muted-foreground">{t(`${T}.ownName`)}</p>
                  ) : null}
                  {link.no_path ? (
                    <p className="flex items-center gap-1.5 text-xs text-warning-text">
                      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                      {t(`${T}.noPath`, { language })}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        <div className="flex items-center justify-end gap-2 border-t pt-4">
          <Button
            type="button"
            variant="cancel"
            disabled={!changed || save.isPending}
            onClick={() => {
              setWords(JSON.parse(savedKey) as MenuWords)
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!changed || save.isPending}
            onClick={() => {
              save.mutate(
                { id: menu.id, body: bodyOf(menu, words) },
                {
                  onSuccess: () => {
                    toast.success(t(`${T}.menuSaved`, { language }))
                  },
                  onError: (error) => {
                    toast.error(errorText(t, error))
                  },
                }
              )
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      </div>
    </SectionCard>
  )
}
