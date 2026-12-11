import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import {
  SHOP_REDIS_COMMANDS,
  SHOP_REDIS_FAMILIES,
  SHOP_REDIS_NS_FIRST_SUFFIXES,
} from "../docker/redis-acl"

/**
 * The Docker shop's Redis ACL against the shop's own code (apps/backend,
 * packages/server-kit), read at test time: every key family the shop writes
 * under its namespace (`qt:<family>:${…}`) is on the ACL, and every command
 * its Lua scripts call (Redis checks a script's commands against the user
 * too) is allowed. A family or a command added to the shop without the ACL
 * breaks this test, not a deployed shop (`NOPERM`: the control plane's
 * one-step sign-in, 2026-12-11, `qt:nonce:` missing).
 */

const APPS = join(__dirname, "../../../../..")
const ROOTS = [
  join(APPS, "backend/src"),
  join(APPS, "backend/medusa-config.ts"),
  join(APPS, "../packages/server-kit/src"),
]

/**
 * Families on the shop's own Redis (`EVENTS_REDIS_URL`), never on the shared
 * one: the BullMQ queues and Medusa's cache (lib/redis/background.ts).
 */
const OWN_REDIS_FAMILIES = new Set(["bull", "cache"])

const SKIPPED =
  /(^|\/)(__tests__|__fixtures__|integration-tests|node_modules)(\/|$)|\.(spec|test)\.[cm]?[jt]sx?$/

function sources(path: string): string[] {
  if (statSync(path).isFile()) {
    return /\.[cm]?[jt]sx?$/.test(path) && !SKIPPED.test(path) ? [path] : []
  }
  return readdirSync(path)
    .filter((name) => !SKIPPED.test(`/${name}/`))
    .flatMap((name) => sources(join(path, name)))
}

const files = ROOTS.flatMap(sources).map((path) => ({
  name: relative(APPS, path),
  text: readFileSync(path, "utf8"),
}))

function matches(pattern: RegExp): { name: string; value: string }[] {
  return files.flatMap(({ name, text }) =>
    [...text.matchAll(pattern)].map((match) => ({ name, value: match[1] ?? "" }))
  )
}

describe("the Docker shop's Redis ACL against the shop's code", () => {
  it("reads the shop's sources", () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it("lists every key family the shop writes under its namespace", () => {
    const found = matches(/qt:([a-z][a-z0-9-]*):\$\{/g)
    const families = new Set(found.map(({ value }) => value))
    // The scan still sees the shop's templates
    for (const family of ["lock", "web", "nonce", "bull"]) {
      expect(families).toContain(family)
    }
    const allowed = new Set<string>([...SHOP_REDIS_FAMILIES, ...OWN_REDIS_FAMILIES])
    expect(found.filter(({ value }) => !allowed.has(value))).toEqual([])
  })

  it("lists every key whose namespace comes before its family", () => {
    const users = files.filter(({ text }) => text.includes("qt:${"))
    expect(users.length).toBeGreaterThan(0)
    const unlisted = users.filter(
      ({ text }) => !SHOP_REDIS_NS_FIRST_SUFFIXES.some((suffix) => text.includes(suffix))
    )
    expect(unlisted.map(({ name }) => name)).toEqual([])
  })

  it("allows every command the shop's Lua scripts call", () => {
    const found = matches(/redis\.p?call\(\s*["']([A-Za-z]+)["']/g)
    const commands = new Set(found.map(({ value }) => value.toLowerCase()))
    expect(commands).toContain("hset")
    const allowed = new Set<string>(SHOP_REDIS_COMMANDS)
    expect(found.filter(({ value }) => !allowed.has(value.toLowerCase()))).toEqual([])
  })
})
