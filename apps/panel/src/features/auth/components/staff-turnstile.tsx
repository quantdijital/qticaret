import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { TurnstileGate, TurnstilePublic } from "@qticaret/types"
import { TurnstileWidget, loadTurnstile } from "@/lib/turnstile"
import type { StaffGate } from "../api/gated-post"
import { apiFetch } from "@/lib/connection"

/**
 * The sign-in pages' public settings, asked before a session (adr/0044 Ek
 * 2026-11-24): Turnstile's site key, nothing of the shop.
 */
export interface PublicConfig {
  turnstile: TurnstilePublic
}

export const publicConfigQuery = () =>
  queryOptions({
    queryKey: ["public-config"],
    queryFn: async (): Promise<PublicConfig> => {
      const response = await apiFetch("/admin/public-config", {
        headers: { accept: "application/json" },
      })
      if (!response.ok) {
        throw Object.assign(new Error(`public-config ${String(response.status)}`), {
          status: response.status,
        })
      }
      return (await response.json()) as PublicConfig
    },
    staleTime: Infinity,
    retry: 1,
  })

export interface StaffTurnstile {
  /** For `postGated`; its token is null when the backend gave no site key. */
  gate: StaffGate
  /** Starts the widget ahead of the send (the form's first touch). */
  warm: () => void
  /** The widget's place in the form, its room held while the shop uses Turnstile. */
  slot: ReactNode
}

/**
 * A sign-in page's Turnstile widget (adr/0044 Ek 2026-11-24): the panel's
 * gates (`staff_login`, `staff_password_reset`) want a token with every
 * request. A form that holds the widget's room (the sign-in pages, the
 * owner 2026-12-11) draws it with the page and shows it always, full
 * width; a second widget on the same form loads at the first touch and
 * shows only when Cloudflare wants an interaction.
 */
export function useStaffTurnstile(
  action: Extract<TurnstileGate, "staff_login" | "staff_register" | "staff_password_reset">,
  { reserve = true }: { reserve?: boolean } = {}
): StaffTurnstile {
  const { t, i18n } = useTranslation()
  const client = useQueryClient()
  // Asked with the page; a send before the answer waits for it
  const config = useQuery(publicConfigQuery())
  const siteKey = config.data?.turnstile.site_key ?? null
  const language = i18n.language
  const [active, setActive] = useState(false)
  const [interactive, setInteractive] = useState(false)
  const widget = useRef<TurnstileWidget | null>(null)
  const starting = useRef<Promise<TurnstileWidget> | null>(null)
  const container = useRef<{ element: HTMLElement | null; waiting: ((el: HTMLElement) => void)[] }>(
    { element: null, waiting: [] }
  )

  const place = useCallback((element: HTMLDivElement | null) => {
    container.current.element = element
    if (element) {
      const waiting = container.current.waiting
      container.current.waiting = []
      for (const resolve of waiting) {
        resolve(element)
      }
    }
  }, [])

  useEffect(
    () => () => {
      widget.current?.destroy()
      widget.current = null
      starting.current = null
    },
    []
  )

  const start = useCallback(
    (key: string): Promise<TurnstileWidget> => {
      if (starting.current) {
        return starting.current
      }
      setActive(true)
      const element = new Promise<HTMLElement>((resolve) => {
        const known = container.current.element
        if (known) {
          resolve(known)
        } else {
          container.current.waiting.push(resolve)
        }
      })
      const started = Promise.all([loadTurnstile(), element]).then(([api, at]) => {
        widget.current ??= new TurnstileWidget(api, at, {
          siteKey: key,
          action,
          language,
          theme: "auto",
          // A form that holds the widget's room shows it there; a second one only when it wants a click
          appearance: reserve ? "always" : "interaction-only",
          onInteractive: setInteractive,
        })
        return widget.current
      })
      // A script that did not load may load at the next try
      started.catch(() => {
        starting.current = null
      })
      starting.current = started
      return started
    },
    [action, language, reserve]
  )

  const gate = useMemo<StaffGate>(
    () => ({
      take: async () => {
        const key = (await client.query({ ...publicConfigQuery(), staleTime: "static" })).turnstile
          .site_key
        return key ? (await start(key)).take() : null
      },
      spent: () => {
        widget.current?.spent()
      },
    }),
    [client, start]
  )

  const warm = useCallback(() => {
    if (siteKey) {
      start(siteKey)
        .then((started) => {
          started.prepare()
        })
        .catch(() => undefined)
    }
  }, [siteKey, start])

  // A held room is filled at once: the widget is drawn and checks while the form is typed in, so
  // the room is never empty. Only once the slot is on the page (the app's build draws none).
  const reserved = reserve && (config.isPending || siteKey !== null)
  useEffect(() => {
    if (reserve && siteKey && container.current.element) {
      warm()
    }
  }, [reserve, siteKey, warm])

  // The widget's room, held from the page's first paint while the shop uses Turnstile (its site
  // key asked, or given), so neither its appearance nor its going moves the form; it sits above the
  // send button, the full width of the form. The widget measures that width when it is drawn and
  // picks `flexible` (300 px and up, stretched to the form) or `compact` below (`lib/turnstile.ts`).
  // The height is the flexible box's 65 px (`compact` grows it), whatever state Cloudflare's box
  // is in (loading, error, expired). A second widget on the same form (`reserve: false`) is drawn
  // out of the flow, still at the form's width, and takes room only while it wants an interaction.
  const slot =
    reserved || active ? (
      <div
        data-turnstile=""
        data-interactive={interactive ? "" : undefined}
        className={
          reserved || interactive
            ? "flex w-full min-w-0 flex-col"
            : "pointer-events-none absolute inset-x-0 top-0 h-0 overflow-hidden"
        }
      >
        <p role="status" className="sr-only">
          {interactive ? t("login.turnstile.hint") : null}
        </p>
        <div
          ref={place}
          role="group"
          aria-label={t("login.turnstile.label")}
          className="min-h-[65px] w-full leading-[0] [&_iframe]:mx-auto [&_iframe]:block [&_iframe]:max-w-full"
        />
      </div>
    ) : null

  return { gate, warm, slot }
}
