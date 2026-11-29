"use client"

import { X } from "lucide-react"
import { useLanguageSuggestion } from "@qticaret/ui/hooks/use-languages"
import { cn } from "@qticaret/ui/lib/utils"

/**
 * The language suggestion band (docs/24 §5 row 1, K2): a small closable
 * card offering the page in the visitor's browser language, in that
 * language. Drawn only in the browser (never in the server's HTML, so
 * never a search snippet; `data-nosnippet` besides), never for a crawler,
 * and never a redirect: the link is a plain link, closing only hides it.
 */
export function LanguageBand({
  label,
  aboveBottomBar,
}: {
  /** The card's name for a screen reader, in the page's language. */
  label: string
  aboveBottomBar: boolean
}) {
  const suggestion = useLanguageSuggestion()
  if (!suggestion) {
    return null
  }
  const { link, words, close } = suggestion
  return (
    <aside
      aria-label={label}
      data-nosnippet=""
      data-gf-language-band=""
      lang={link.lang}
      className={cn(
        "fixed left-4 z-(--z-raised) flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-box border border-rule bg-paper py-2 pr-1 pl-4 text-sm shadow-float-edged sm:max-w-sm lg:left-6 lg:bottom-6",
        aboveBottomBar ? "bottom-[calc(5rem+env(safe-area-inset-bottom))]" : "bottom-4"
      )}
    >
      <p className="min-w-0 flex-1">
        {words.text}{" "}
        <a
          href={link.href}
          hrefLang={link.lang}
          className="font-semibold underline transition-colors duration-(--dur-short) hover:text-text-2"
        >
          {words.link}
        </a>
      </p>
      <button
        type="button"
        onClick={close}
        aria-label={words.close}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-button text-text-2 transition-colors duration-(--dur-short) hover:bg-well hover:text-text lg:pointer-fine:size-8"
      >
        <X className="size-4" aria-hidden="true" strokeWidth={2} />
      </button>
    </aside>
  )
}
