import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { appearanceQuery } from "@/features/settings/api/appearance"
import { useStoreName } from "@/features/settings/api/store"

/**
 * The shop's mark at the start of the phone's top bar, on every screen
 * (the owner, 2026-12-12: "Mağaza logosu sabit her yerde görünmeli"): its
 * logo for the page's ground (the dark one in dark mode, the light one
 * else), 28 px tall at its own width; without a logo its site icon, else
 * its initial on the brand colour, as the menu shows it. It leads to the
 * summary, as a phone app's mark does; its name is the link's.
 */
export function PhoneStoreMark() {
  const { t } = useTranslation()
  const storeName = useStoreName()
  const { data } = useQuery(appearanceQuery())
  const values = data?.values
  const name = storeName ?? t("app.name")
  const light = values?.logo_light_url ?? null
  const dark = values?.logo_dark_url ?? light
  const icon = values?.favicon_url ?? null
  return (
    <Link
      to="/"
      aria-label={name}
      title={name}
      className="flex h-7 max-w-full min-w-0 items-center outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      {light ? (
        <>
          <img src={light} alt="" className="h-7 w-auto max-w-full object-contain dark:hidden" />
          <img
            src={dark ?? light}
            alt=""
            className="hidden h-7 w-auto max-w-full object-contain dark:block"
          />
        </>
      ) : icon ? (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-background p-0.5">
          <img src={icon} alt="" className="size-full object-contain" />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground"
        >
          {name.slice(0, 1).toLocaleUpperCase("tr")}
        </span>
      )}
    </Link>
  )
}
