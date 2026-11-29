"use client"

import { Globe } from "lucide-react"
import { useLanguages } from "@qticaret/ui/hooks/use-languages"
import { cn } from "@qticaret/ui/lib/utils"

/**
 * The language switcher (docs/24 B-6, K2): plain links to the same page in
 * the shop's other languages, each with its `hreflang` and `lang` and named
 * in its own language. Never a redirect, never a script choice: the address
 * alone decides the language. Nothing at all while the shop serves one
 * language, or where the shop switched it off (`show`).
 *
 * `header`: the other languages beside the tools, from 1024 px (a phone
 * finds them in the footer). `footer`: every language on the bottom line,
 * the page's own marked.
 */
export function LanguageSwitch({
  place,
  show = true,
  label,
  className,
}: {
  place: "header" | "footer"
  show?: boolean
  /** The group's name for a screen reader ("Dil"). */
  label: string
  className?: string
}) {
  const { links } = useLanguages()
  if (!show || links.length < 2) {
    return null
  }
  if (place === "header") {
    return (
      <span data-gf-languages="header" className={cn("flex items-center max-lg:hidden", className)}>
        {links
          .filter((link) => !link.current)
          .map((link) => (
            <a
              key={link.locale}
              href={link.href}
              hrefLang={link.lang}
              lang={link.lang}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-button px-2 text-2xs font-semibold text-text-2 no-underline transition-colors duration-(--dur-short) hover:text-text lg:pointer-fine:min-h-8"
            >
              <Globe className="size-4" aria-hidden="true" strokeWidth={1.75} />
              {link.name}
            </a>
          ))}
      </span>
    )
  }
  return (
    <nav aria-label={label} data-gf-languages="footer" className={className}>
      <ul className="flex flex-wrap items-center gap-x-3">
        {links.map((link) => (
          <li key={link.locale}>
            <a
              href={link.href}
              hrefLang={link.lang}
              lang={link.lang}
              aria-current={link.current ? "true" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center text-xs no-underline transition-colors duration-(--dur-short) hover:text-text lg:pointer-fine:min-h-8",
                link.current ? "font-semibold text-text" : "text-text-2"
              )}
            >
              {link.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
