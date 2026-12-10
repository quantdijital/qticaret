import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { Clock, CornerDownLeft, Plus, Search, Store } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@qticaret/admin-ui/ui/command"
import { Kbd } from "@qticaret/admin-ui/ui/kbd"
import { useMe } from "@/features/auth/api"
import { tenantKey, tenantsQuery } from "@/features/tenants/api"
import type { TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { matches, recentShops } from "@/lib/recent-shops"
import { navFor } from "./navigation"
import { usePaletteKeys } from "./palette-keys"

const SHOP_TABS = ["general", "plan", "setup", "support", "people", "notes"] as const
const SEARCH_MS = 200
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The shop whose page is open, from the address and the page's own read (no read of its own). */
function useOpenShop(): { id: string; name: string } | null {
  const client = useQueryClient()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const id = /^\/tenants\/([^/]+)$/.exec(path)?.[1]
  if (!id || id === "new") {
    return null
  }
  const shop = client.getQueryData<TenantDetail>(tenantKey(id))
  return shop ? { id, name: shop.tenant.name } : null
}

function Row({
  icon: Icon,
  label,
  detail,
  code,
  value,
  onSelect,
}: {
  icon: LucideIcon
  label: string
  detail?: string | null | undefined
  code?: string | undefined
  value: string
  onSelect: () => void
}) {
  return (
    <CommandItem value={value} onSelect={onSelect}>
      <Icon aria-hidden="true" className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        {label}
        {detail ? <span className="ml-2 text-muted-foreground">{detail}</span> : null}
      </span>
      {code ? <span className="font-mono text-xs text-muted-foreground">{code}</span> : null}
    </CommandItem>
  )
}

/**
 * The top bar's search (docs/18 §7 "Komut paleti"): "Mağaza ara ⌘K" opens
 * one box that finds a shop by name, address or Mağaza No (the list's own
 * search, the first eight), the shops looked at last, the menu's pages,
 * the open shop's tabs, and a few things to do. Enter goes; Escape closes.
 */
export function ShopSearch() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const me = useMe()
  const shop = useOpenShop()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [asked, setAsked] = useState("")
  const toggle = useCallback(() => {
    setOpen((now) => !now)
  }, [])
  const show = useCallback(() => {
    setOpen(true)
  }, [])
  usePaletteKeys(toggle, show)
  useEffect(() => {
    const wait = setTimeout(() => {
      setAsked(text.trim())
    }, SEARCH_MS)
    return () => {
      clearTimeout(wait)
    }
  }, [text])
  const found = useQuery({
    ...tenantsQuery({ status: "all", q: asked, page: 0 }),
    enabled: open && asked.length >= 2,
  })
  const recent = useMemo(() => (open ? recentShops() : []), [open])
  const close = () => {
    setOpen(false)
    setText("")
    setAsked("")
  }
  const goShop = (id: string, part?: string) => {
    close()
    void navigate({ to: "/tenants/$id", params: { id }, search: part ? { part } : {} })
  }
  const query = text.trim()
  const shops = asked.length >= 2 ? (found.data?.tenants.slice(0, 8) ?? []) : []
  const pages = navFor(me?.role)
    .flatMap((group) => group.items)
    .filter((item) => item.to && matches(query, t(`nav.${item.key}`)))
  const tabs = shop
    ? SHOP_TABS.filter((key) => matches(query, t(`shopTabs.${key}`), shop.name))
    : []
  const actions = [
    ...(canManageShops(me?.role)
      ? [{ key: "new", label: t("palette.do.newShop"), icon: Plus, to: "/tenants/new" as const }]
      : []),
  ].filter((each) => matches(query, each.label))
  const views = (["unhealthy", "overdue", "setup_incomplete"] as const).filter((view) =>
    matches(query, t(`palette.do.views.${view}`))
  )
  const recentShown = query === "" ? recent : []
  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-keyshortcuts="Meta+K Control+K"
        className="flex h-9 w-full max-w-sm min-w-0 items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{t("palette.open")}</span>
        <Kbd className="ml-auto hidden sm:inline-flex">{isMac() ? "⌘K" : "Ctrl K"}</Kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setOpen(true)
          } else {
            close()
          }
        }}
        title={t("palette.title")}
        description={t("palette.description")}
        shouldFilter={false}
        className="top-[15vh] translate-y-0 sm:max-w-xl"
      >
        <CommandInput
          value={text}
          onValueChange={setText}
          placeholder={t("palette.placeholder")}
          aria-label={t("palette.title")}
        />
        <CommandList className="max-h-[60vh]">
          <CommandEmpty>
            {asked.length >= 2 && found.isFetching
              ? t("palette.searching")
              : t("palette.empty", { query })}
          </CommandEmpty>
          {recentShown.length > 0 ? (
            <CommandGroup heading={t("palette.groups.recent")}>
              {recentShown.map((each) => (
                <Row
                  key={each.id}
                  value={`recent:${each.id}`}
                  icon={Clock}
                  label={each.name}
                  detail={each.address}
                  code={each.shop_no}
                  onSelect={() => {
                    goShop(each.id)
                  }}
                />
              ))}
            </CommandGroup>
          ) : null}
          {shops.length > 0 ? (
            <CommandGroup heading={t("palette.groups.shops")}>
              {shops.map((each) => (
                <Row
                  key={each.id}
                  value={`shop:${each.id}`}
                  icon={Store}
                  label={each.name}
                  detail={each.primary_hostname ?? each.slug}
                  code={each.shop_no}
                  onSelect={() => {
                    goShop(each.id)
                  }}
                />
              ))}
            </CommandGroup>
          ) : null}
          {shop && tabs.length > 0 ? (
            <CommandGroup heading={t("palette.groups.shop", { name: shop.name })}>
              {tabs.map((key) => (
                <Row
                  key={key}
                  value={`tab:${key}`}
                  icon={CornerDownLeft}
                  label={t(`shopTabs.${key}`)}
                  onSelect={() => {
                    goShop(shop.id, key)
                  }}
                />
              ))}
            </CommandGroup>
          ) : null}
          {pages.length > 0 ? (
            <CommandGroup heading={t("palette.groups.go")}>
              {pages.map((item) => (
                <Row
                  key={item.key}
                  value={`go:${item.key}`}
                  icon={item.icon}
                  label={t(`nav.${item.key}`)}
                  onSelect={() => {
                    close()
                    if (item.to) {
                      void navigate({ to: item.to })
                    }
                  }}
                />
              ))}
            </CommandGroup>
          ) : null}
          {actions.length + views.length > 0 ? (
            <CommandGroup heading={t("palette.groups.do")}>
              {actions.map((each) => (
                <Row
                  key={each.key}
                  value={`do:${each.key}`}
                  icon={each.icon}
                  label={each.label}
                  onSelect={() => {
                    close()
                    void navigate({ to: each.to })
                  }}
                />
              ))}
              {views.map((view) => (
                <Row
                  key={view}
                  value={`view:${view}`}
                  icon={Search}
                  label={t(`palette.do.views.${view}`)}
                  onSelect={() => {
                    close()
                    void navigate({ to: "/tenants", search: { view } })
                  }}
                />
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </>
  )
}
