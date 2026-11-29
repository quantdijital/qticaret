import { SERP_TEXT_LENGTH, fitsSerp } from "../pixel-width"
import { PREFIX } from "./rules-shared"
import type { AdvisorFacts, LanguageFacts, Rule, SeoIssue } from "./types"

/**
 * Rules per storefront language (docs/14 §3.11, docs/24 C8, K10, K22): for
 * each language the shop turned on besides Turkish, whether the page has
 * a whole, approved version with an address there (else it is in no
 * index, hreflang or sitemap there), whether its title there fits a
 * search result, is the only one of its kind with that title in the
 * language, and carries no Turkish leftover. A kind whose texts have no
 * language rows yet (`translated: null`) is not judged: nothing can be
 * done about it in the panel. No turned-on language: no finding, so a
 * Turkish-only shop's scores stay as they were.
 */

/** Letters only Turkish writes among the Latin ones: a word with one is a leftover on an English page. */
const TURKISH_LETTERS = /[ğĞıİşŞ]/u

/** The words of `texts` that carry a Turkish-only letter, each once, at most `limit`. */
export function turkishLeftovers(texts: readonly string[], limit = 5): string[] {
  const found = new Set<string>()
  for (const text of texts) {
    for (const word of text.split(/[^\p{L}\p{N}'-]+/u)) {
      if (word && TURKISH_LETTERS.test(word)) {
        found.add(word)
        if (found.size >= limit) {
          return [...found]
        }
      }
    }
  }
  return [...found]
}

/** The title a search result shows in the language: its own words and the shop's name, as the default templates write it. */
export const languageSerpTitle = (title: string, shop: string): string =>
  shop ? `${title} | ${shop}` : title

const id = (facts: AdvisorFacts, rule: string) => `${PREFIX[facts.kind]}-${rule}`

// The first language (in the shop's order) a check finds a problem in
function firstFinding(
  facts: AdvisorFacts,
  check: (language: LanguageFacts) => Omit<SeoIssue, "ruleId"> | null,
  rule: string
): SeoIssue | null {
  for (const language of facts.languages ?? []) {
    if (language.translated === null) {
      continue
    }
    const finding = check(language)
    if (finding) {
      return { ruleId: id(facts, rule), ...finding }
    }
  }
  return null
}

const missing: Rule = (facts) =>
  firstFinding(
    facts,
    (language) =>
      language.translated && language.hasPath
        ? null
        : {
            severity: "medium",
            category: "technical",
            params: { locale: language.locale, missing: language.translated ? "path" : "text" },
            fix: { kind: "manual", action: "edit_translation" },
          },
    "LANG-01"
  )

// The checks below read a version that exists there
const whole = (language: LanguageFacts): language is LanguageFacts & { title: string } =>
  language.translated === true && language.hasPath && language.title !== null

const titleLength: Rule = (facts) =>
  firstFinding(
    facts,
    (language) => {
      if (!whole(language)) {
        return null
      }
      const { min, max } = SERP_TEXT_LENGTH.title
      const shown = language.serpTitle ?? language.title
      const length = Array.from(shown).length
      return length >= min && length <= max && fitsSerp("title", shown)
        ? null
        : {
            severity: "medium",
            category: "meta",
            params: { locale: language.locale, length, min, max },
            fix: { kind: "manual", action: "edit_translation" },
          }
    },
    "LANG-02"
  )

const titleUnique: Rule = (facts) =>
  firstFinding(
    facts,
    (language) =>
      whole(language) && language.duplicateTitles > 0
        ? {
            severity: "medium",
            category: "meta",
            params: { locale: language.locale, count: language.duplicateTitles },
            fix: { kind: "manual", action: "edit_translation" },
          }
        : null,
    "LANG-03"
  )

const leftovers: Rule = (facts) =>
  firstFinding(
    facts,
    (language) =>
      whole(language) && language.turkishWords.length > 0
        ? {
            severity: "high",
            category: "content",
            params: { locale: language.locale, words: language.turkishWords.join(", ") },
            fix: { kind: "manual", action: "edit_translation" },
          }
        : null,
    "LANG-04"
  )

export const LANGUAGE_RULES: readonly Rule[] = [missing, titleLength, titleUnique, leftovers]
