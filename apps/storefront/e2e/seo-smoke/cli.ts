/**
 * `pnpm seo:smoke -- --base <url> [--paths <file>] [--save <file>] [--compare <file>] [--host <host>]`
 *
 * Asks a running storefront for its sample pages as Googlebot, once per
 * crawl variant (`src/test/seo-crawl.ts`: no Accept-Language, `tr`, `en-US`,
 * a language cookie, `x-medusa-locale`, a forged `x-forwarded-host`), never
 * following a redirect, and checks docs/24 §9.1: status, no `Location`, no
 * hreflang `Link` header, no language in `Vary`, the same body for every
 * variant, `<html lang>`, a self and absolute canonical, reciprocal
 * hreflang, JSON-LD that parses and prices in the page's visible currency.
 * `--save` writes the pages' SEO (head tags + JSON-LD); `--compare` diffs
 * today's against a saved one. Exit code 0 when all is well, 1 on a failed
 * check or a difference, 2 on an error.
 */
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { CRAWL_VARIANTS, GOOGLEBOT_UA } from "../../src/test/seo-crawl.ts"
import { print, printError } from "../resolved-style/print.ts"
import { CHECKS, checkRow } from "./checks.ts"
import type { CheckName, Fetched, Result, Row } from "./checks.ts"
import { discoveredRows, rowsFrom } from "./discover.ts"
import { hreflangCheck } from "./hreflang.ts"
import { pageSeoOf } from "./html.ts"
import type { PageSeo } from "./html.ts"
import { diffSnapshots, snapshotEntry } from "./snapshot.ts"
import type { SeoSnapshot } from "./snapshot.ts"

const USAGE =
  "seo:smoke -- --base <url> [--paths <rows.json>] [--save <file>] [--compare <file>] [--host <canonical host>]"

interface Args {
  base: URL
  paths: string | null
  save: string | null
  compare: string | null
  host: string | null
}

function parse(argv: string[]): Args {
  const list = argv.filter((arg) => arg !== "--")
  const values = new Map<string, string>()
  for (let i = 0; i < list.length; i += 2) {
    const [key, value] = [list[i] ?? "", list[i + 1]]
    if (!["--base", "--paths", "--save", "--compare", "--host"].includes(key) || !value) {
      throw new Error(`bad option ${key}\n${USAGE}`)
    }
    values.set(key, value)
  }
  const base = values.get("--base")
  if (!base) {
    throw new Error(USAGE)
  }
  // pnpm runs the script in the package; a file is the caller's
  const cwd = process.env["INIT_CWD"] ?? process.cwd()
  const file = (key: string) => (values.has(key) ? resolve(cwd, values.get(key) ?? "") : null)
  return {
    base: new URL(base),
    paths: file("--paths"),
    save: file("--save"),
    compare: file("--compare"),
    host: values.get("--host") ?? null,
  }
}

async function fetchAs(base: URL, path: string, headers: Record<string, string>) {
  const response = await fetch(new URL(path, base), {
    redirect: "manual",
    headers: { "user-agent": GOOGLEBOT_UA, ...headers },
  })
  return { response, text: await response.text() }
}

async function crawl(base: URL, path: string): Promise<Fetched[]> {
  const answers: Fetched[] = []
  // One at a time: a development server renders slowly, and the run must not be what fails
  for (const variant of CRAWL_VARIANTS) {
    const { response, text } = await fetchAs(base, path, variant.headers)
    const header = (name: string) => response.headers.get(name)
    answers.push({
      variant: variant.name,
      status: response.status,
      location: header("location"),
      link: header("link"),
      vary: header("vary"),
      contentLanguage: header("content-language"),
      html: text,
    })
  }
  return answers
}

const cell = (result: Result) => result.verdict.padEnd(6)

async function main(): Promise<number> {
  const args = parse(process.argv.slice(2))
  const get = async (path: string) => {
    const { response, text } = await fetchAs(args.base, path, {})
    return { status: response.status, text }
  }
  const saved = args.compare
    ? (JSON.parse(await readFile(args.compare, "utf8")) as SeoSnapshot)
    : null
  const defaults = new URL("./default-paths.json", import.meta.url).pathname
  // A comparison asks for the saved pages again, not what the sitemap lists today
  const rows: Row[] =
    saved && !args.paths
      ? Object.entries(saved).map(([path, entry]) => ({
          path,
          status: typeof entry["status"] === "number" ? entry["status"] : 200,
        }))
      : await rowsFrom(args.paths ?? defaults)
  if (!args.paths && !saved) {
    const found = await discoveredRows(get)
    rows.push(...found.rows.filter((row) => !rows.some((each) => each.path === row.path)))
    print(`paths: ${String(rows.length)} (default rows + ${found.from})`)
  }
  const seen = new Map<string, Promise<PageSeo | null>>()
  const seoAt = (path: string) => {
    if (!seen.has(path)) {
      seen.set(
        path,
        get(path).then((page) => (page.status === 200 ? pageSeoOf(page.text) : null))
      )
    }
    return seen.get(path) ?? Promise.resolve(null)
  }
  const width = Math.min(48, Math.max(...rows.map((row) => row.path.length), 4))
  print(`${"path".padEnd(width)}  ${CHECKS.map((name) => name.padEnd(6)).join(" ")}`)
  const details: string[] = []
  const snapshot: SeoSnapshot = {}
  let failed = false
  for (const row of rows) {
    const answers = await crawl(args.base, row.path)
    const { seo, ...results } = checkRow(row, answers, args.base, args.host)
    const all: Record<CheckName, Result> = {
      ...results,
      hreflang: await hreflangCheck(row.path, seo, args.base, seoAt),
    }
    const label = row.path.length > width ? `${row.path.slice(0, width - 1)}…` : row.path
    print(`${label.padEnd(width)}  ${CHECKS.map((name) => cell(all[name])).join(" ")}`)
    for (const name of CHECKS) {
      const { verdict, detail } = all[name]
      failed ||= verdict === "FAIL"
      if ((verdict === "FAIL" || verdict === "warn") && detail) {
        details.push(`${verdict} ${row.path} ${name}: ${detail}`)
      }
    }
    snapshot[row.path] = snapshotEntry(answers[0]?.status ?? 0, seo)
  }
  if (details.length) {
    print(`\n${details.join("\n")}`)
  }
  if (args.save) {
    await writeFile(args.save, `${JSON.stringify(snapshot, null, 2)}\n`)
    print(`\nsaved ${String(rows.length)} pages' SEO to ${args.save}`)
  }
  if (args.compare && saved) {
    const diff = diffSnapshots(saved, snapshot)
    print(
      diff.length
        ? `\nSEO differs from ${args.compare}:\n${diff.join("\n")}`
        : `\nSEO same as ${args.compare}`
    )
    failed ||= diff.length > 0
  }
  print(failed ? "\nseo:smoke FAILED" : "\nseo:smoke passed")
  return failed ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    printError(error instanceof Error ? error.message : String(error))
    process.exit(2)
  }
)
