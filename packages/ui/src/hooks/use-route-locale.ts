"use client"

import { createContext, createElement, useContext } from "react"
import type { ReactNode } from "react"
import { ROUTE_DEFAULT_LOCALE } from "../routes"
import type { RouteLocale } from "../routes"

const RouteLocaleContext = createContext<RouteLocale>(ROUTE_DEFAULT_LOCALE)

/**
 * The page's language for the client components under it (docs/24 B-3):
 * the storefront's frame gives the request's (the proxy's `x-qt-locale`).
 * The server components take it from their words (`localeOf(t)`).
 */
export function RouteLocaleProvider({
  locale,
  children,
}: {
  locale: RouteLocale
  children: ReactNode
}) {
  return createElement(RouteLocaleContext.Provider, { value: locale }, children)
}

/** The page's language; the default (Turkish) outside a provider (a test, an error page). */
export const useRouteLocale = (): RouteLocale => useContext(RouteLocaleContext)
