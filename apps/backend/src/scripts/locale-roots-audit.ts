import type { ExecArgs } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { LOCALE_ROOTS, startsInLocaleRoot } from "../lib/seo/paths"
import { splitTarget } from "../lib/seo/redirects/rules"
import { SEO_REDIRECTS_MODULE } from "../modules/seo-redirects"
import type SeoRedirectsModuleService from "../modules/seo-redirects/service"
import { URL_REGISTRY_MODULE } from "../modules/url-registry"
import type UrlRegistryModuleService from "../modules/url-registry/service"

interface EntryRow {
  id: string
  locale: string
  path: string
  status: string
  entity_type: string
  entity_id: string
}

interface RuleRow {
  id: string
  source: string
  match: string
  target: string | null
  status: number
}

export interface LocaleRootFinding {
  kind: "url_entry" | "redirect_source" | "redirect_pattern" | "redirect_target"
  id: string
  path: string
  detail: string
}

// A pattern whose first segment is a placeholder (`/:a/x`, `/*`) matches `/en/...` too
const opensWithPlaceholder = (source: string): boolean => {
  const first = source.split("/")[1] ?? ""
  return first === "*" || first.startsWith(":")
}

/** What lies under a language root (docs/24 §3 "0"), from the rows the script read. */
export function localeRootFindings(
  entries: readonly EntryRow[],
  rules: readonly RuleRow[]
): LocaleRootFinding[] {
  const findings: LocaleRootFinding[] = []
  for (const entry of entries) {
    if (startsInLocaleRoot(entry.path)) {
      findings.push({
        kind: "url_entry",
        id: entry.id,
        path: entry.path,
        detail: `${entry.locale} ${entry.status} ${entry.entity_type}:${entry.entity_id}`,
      })
    }
  }
  for (const rule of rules) {
    const detail = `${rule.match} ${String(rule.status)} -> ${rule.target ?? "(410)"}`
    if (startsInLocaleRoot(rule.source)) {
      findings.push({ kind: "redirect_source", id: rule.id, path: rule.source, detail })
    } else if (rule.match === "pattern" && opensWithPlaceholder(rule.source)) {
      findings.push({ kind: "redirect_pattern", id: rule.id, path: rule.source, detail })
    }
    if (rule.target !== null && startsInLocaleRoot(splitTarget(rule.target).path)) {
      findings.push({ kind: "redirect_target", id: rule.id, path: rule.target, detail })
    }
  }
  return findings
}

const ENTRY_FIELDS = ["id", "locale", "path", "status", "entity_type", "entity_id"]
const RULE_FIELDS = ["id", "source", "match", "target", "status"]
// Every row: a list read stops at Medusa's default page otherwise, and the audit would miss some
const ALL_ENTRIES = { select: ENTRY_FIELDS, take: null }
const ALL_RULES = { select: RULE_FIELDS, take: null }

/**
 * `pnpm --filter @qticaret/backend seo:locale-roots-audit` (docs/24 §3 "0",
 * PR 0-1): the URL registry's paths and the redirect rules' sources and
 * targets under a language root (`/en`, `/en-xx`), which records may no
 * longer take. Old addresses there (an earlier site's English pages) still
 * work today; they are listed so they are looked at before English pages
 * go live. Pattern rules opening with a placeholder are listed too: they
 * match `/en/...` as well. Reads only, never writes; prints one line per
 * finding and a count.
 */
export default async function localeRootsAudit({
  container,
}: ExecArgs): Promise<LocaleRootFinding[]> {
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const redirects = container.resolve<SeoRedirectsModuleService>(SEO_REDIRECTS_MODULE)
  // `/en%` reads `/enerji` too; the predicate keeps only the language roots
  const likes = LOCALE_ROOTS.map((root) => `/${root}%`)
  const [entries, sources, targets, patterns] = await Promise.all([
    registry.listUrlEntries({ $or: likes.map((like) => ({ path: { $like: like } })) }, ALL_ENTRIES),
    redirects.listSeoRedirects(
      { $or: likes.map((like) => ({ source: { $like: like } })) },
      ALL_RULES
    ),
    redirects.listSeoRedirects(
      { $or: likes.map((like) => ({ target: { $like: like } })) },
      ALL_RULES
    ),
    redirects.listSeoRedirects({ match: "pattern" }, ALL_RULES),
  ])
  const rules = new Map<string, RuleRow>()
  for (const rule of [...sources, ...targets, ...patterns] as RuleRow[]) {
    rules.set(rule.id, rule)
  }
  const findings = localeRootFindings(entries, [...rules.values()])
  for (const finding of findings) {
    process.stdout.write(`${finding.kind}\t${finding.id}\t${finding.path}\t${finding.detail}\n`)
  }
  process.stdout.write(
    `locale roots (${LOCALE_ROOTS.join(", ")}): ${String(findings.length)} found\n`
  )
  logger.info({ event: "seo.locale_roots_audit", found: findings.length })
  return findings
}
