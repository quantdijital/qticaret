import { forbiddenVary, hasAlternateLink } from "../../src/test/seo-crawl.ts"
import { digestOf, offersOf, pageSeoOf, typesOf, visibleText } from "./html.ts"
import type { PageSeo } from "./html.ts"
import { turkishProductTextIn, turkishShellIn } from "./shell.ts"

/** One crawl variant's answer for a path (docs/24 §9.1). */
export interface Fetched {
  variant: string
  status: number
  location: string | null
  link: string | null
  vary: string | null
  contentLanguage: string | null
  html: string
}

export interface Row {
  path: string
  /** 200 unless the row says otherwise (`/en` today: 404). */
  status: number
}

/** `-`: nothing to check here (a 404's canonical, a page with no JSON-LD). */
export type Verdict = "ok" | "warn" | "FAIL" | "-"

export const CHECKS = [
  "status",
  "redirect",
  "link",
  "vary",
  "digest",
  "lang",
  "shell",
  "canonical",
  "hreflang",
  "json-ld",
  "price",
] as const
export type CheckName = (typeof CHECKS)[number]

export interface Result {
  verdict: Verdict
  detail?: string
}

/** The language a path is in: `/en` and below English, every other address Turkish. */
export const languageOf = (path: string): "tr" | "en" =>
  /^\/en(?:[/?#]|$)/.test(path) ? "en" : "tr"

const CURRENCY = { tr: "TRY", en: "USD" } as const
const CURRENCY_MARKS: Record<string, readonly string[]> = {
  TRY: ["TL", "₺"],
  USD: ["$", "USD"],
  EUR: ["€", "EUR"],
}

const ok = (detail?: string): Result => (detail ? { verdict: "ok", detail } : { verdict: "ok" })
const fail = (detail: string): Result => ({ verdict: "FAIL", detail })
const none = (detail?: string): Result => (detail ? { verdict: "-", detail } : { verdict: "-" })

/** The same check over every variant: the variants it fails for, named. */
function everyVariant(
  answers: readonly Fetched[],
  bad: (answer: Fetched) => string | null
): Result {
  const failures = answers.flatMap((answer) => {
    const why = bad(answer)
    return why ? [`${answer.variant}: ${why}`] : []
  })
  return failures.length ? fail(failures.join("; ")) : ok()
}

/** An amount as a reader sees it in the page's language: `4.140,00` / `4,140.00`, or whole. */
function shownForms(amount: string, lang: "tr" | "en"): string[] {
  const value = Number(amount)
  if (!Number.isFinite(value)) {
    return [amount]
  }
  const locale = lang === "tr" ? "tr-TR" : "en-US"
  const cents = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
  return Number.isInteger(value)
    ? [cents.format(value), whole.format(value)]
    : [cents.format(value)]
}

function priceCheck(seo: PageSeo, html: string, lang: "tr" | "en"): Result {
  const offers = seo.jsonLd.flatMap((block) => (block.ok ? [offersOf(block.value)] : []))
  const currencies = [
    ...offers.flatMap((each) => each.currencies),
    ...(seo.productPrice.currency ? [seo.productPrice.currency] : []),
  ]
  const amounts = [
    ...offers.flatMap((each) => each.amounts),
    ...(seo.productPrice.amount ? [seo.productPrice.amount] : []),
  ]
  if (currencies.length === 0 && amounts.length === 0) {
    return none()
  }
  const expected = CURRENCY[lang]
  const wrong = [...new Set(currencies.filter((currency) => currency !== expected))]
  if (wrong.length) {
    return fail(`priceCurrency ${wrong.join(",")} on a ${lang} page (expected ${expected})`)
  }
  const text = visibleText(html)
  const marks = CURRENCY_MARKS[expected] ?? [expected]
  if (!marks.some((mark) => text.includes(mark))) {
    return fail(`no visible ${expected} price (${marks.join(" or ")}) in the HTML`)
  }
  const unseen = [...new Set(amounts)].filter(
    (amount) => !shownForms(amount, lang).some((form) => text.includes(form))
  )
  return unseen.length
    ? fail(`price ${unseen.join(", ")} not shown in the HTML`)
    : ok(`${expected} ${[...new Set(amounts)].join(", ")}`)
}

function canonicalCheck(seo: PageSeo, base: URL, row: Row, host: string | null): Result {
  if (seo.robots.some((value) => value.includes("noindex"))) {
    return none("noindex")
  }
  if (seo.canonicals.length === 0) {
    return { verdict: "warn", detail: "no canonical (the shop's canonical host not set?)" }
  }
  if (seo.canonicals.length > 1) {
    return fail(`${String(seo.canonicals.length)} canonicals`)
  }
  const canonical = seo.canonicals[0] ?? ""
  if (!/^https?:\/\//.test(canonical)) {
    return fail(`not absolute: ${canonical}`)
  }
  const own = new URL(row.path, base)
  const target = new URL(canonical)
  if (`${target.pathname}${target.search}` !== `${own.pathname}${own.search}`) {
    return fail(`not self: ${canonical}`)
  }
  if (host && target.host !== host) {
    return fail(`host ${target.host}, expected ${host}`)
  }
  return ok(target.host)
}

function langCheck(seo: PageSeo, answer: Fetched, lang: "tr" | "en"): Result {
  const problems = [
    seo.htmlLang?.split("-")[0] === lang ? null : `html lang ${seo.htmlLang ?? "missing"}`,
    seo.ogLocale && !seo.ogLocale.startsWith(`${lang}_`) ? `og:locale ${seo.ogLocale}` : null,
    ...[seo.contentLanguage, answer.contentLanguage].map((value) =>
      value && !value.toLowerCase().startsWith(lang) ? `content-language ${value}` : null
    ),
  ].filter((problem) => problem !== null)
  return problems.length ? fail(problems.join(", ")) : ok(seo.htmlLang ?? "")
}

/**
 * An English page's own words are English (K22): no Turkish shell text in
 * its title or body, and on a product page (its JSON-LD names a `Product`)
 * none of the product page's Turkish words either.
 */
function shellCheck(seo: PageSeo, html: string): Result {
  const text = visibleText(html)
  const isProduct = seo.jsonLd.some((block) => block.ok && typesOf(block.value).includes("Product"))
  const found = [
    ...turkishShellIn(seo.title, text),
    ...(isProduct ? turkishProductTextIn(text) : []),
  ]
  return found.length ? fail(`Turkish UI text: ${found.join(" | ")}`) : ok()
}

/** Every check that needs only this path's answers; hreflang's reciprocity is the caller's. */
export function checkRow(
  row: Row,
  answers: readonly Fetched[],
  base: URL,
  host: string | null
): Record<Exclude<CheckName, "hreflang">, Result> & { seo: PageSeo | null } {
  const baseline = answers[0]
  const lang = languageOf(row.path)
  const digests = new Map(answers.map((answer) => [answer.variant, digestOf(answer.html)]))
  const first = baseline ? digests.get(baseline.variant) : undefined
  const differing = [...digests].filter(([, digest]) => digest !== first).map(([name]) => name)
  const page = baseline?.status === 200 ? baseline : null
  const seo = page ? pageSeoOf(page.html) : null
  return {
    status: everyVariant(answers, (a) =>
      a.status === row.status ? null : `${String(a.status)} (expected ${String(row.status)})`
    ),
    redirect: everyVariant(answers, (a) => (a.location ? `Location ${a.location}` : null)),
    link: everyVariant(answers, (a) => (hasAlternateLink(a.link) ? `Link ${a.link ?? ""}` : null)),
    vary: everyVariant(answers, (a) => {
      const bad = forbiddenVary(a.vary)
      return bad.length ? `Vary ${bad.join(",")}` : null
    }),
    digest: differing.length ? fail(`body differs for ${differing.join(", ")}`) : ok(first),
    lang: seo && page ? langCheck(seo, page, lang) : none(),
    shell: seo && page && lang === "en" ? shellCheck(seo, page.html) : none(),
    canonical: seo ? canonicalCheck(seo, base, row, host) : none(),
    "json-ld": !seo
      ? none()
      : seo.jsonLd.some((block) => !block.ok)
        ? fail("a JSON-LD block does not parse")
        : seo.jsonLd.length
          ? ok(`${String(seo.jsonLd.length)} blocks`)
          : none("none"),
    price: seo && page ? priceCheck(seo, page.html, lang) : none(),
    seo,
  }
}
