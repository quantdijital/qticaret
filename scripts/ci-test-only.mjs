#!/usr/bin/env node
// A branch that changed only tests runs only those tests (adr/0081 Ek
// 2026-12-11): scripts/ci-changes.sh asks this script, with the changed
// files on stdin, whether every one of them is a test file and, if so, which
// jobs to open with which files. Plain Node, no install: it runs in the
// `changes` job, before anything is installed.
//
//   git diff --name-only ... | ci-test-only.mjs
//       nothing when a file is not a test (the usual cut applies), else four
//       lines: the unit groups, the integration suites and the e2e groups (JSON
//       lists for ci.yml's matrices) and the plan (JSON) the jobs read back.
//       "@http" and "@control plane" stand for every shard of that suite
//       (ci-changes.sh spells them out).
//   CI_ONLY=<plan> ci-test-only.mjs --args <part> [package]
//       the runner's arguments for a part (unit <package>, http, modules,
//       control-plane, e2e), one a line, paths relative to the package's
//       folder; "all" when the part runs whole, nothing when it does not run
//
// What counts as a test file follows each runner's own config (jest.config.js,
// the vite/vitest configs). A helper, fixture or setup file runs its whole
// suite (who reads it is not worked out); a file no rule knows ends test-only
// mode, and the branch runs as any other.
import { existsSync, readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { GROUPS, OWN_GROUP, readWorkspaces } from "./ci-unit-groups.mjs"

// Past this many files the suite's usual shards are quicker than one job
// booting Medusa (or signing in) for each file
const MAX_FILES = { http: 24, "control-plane": 12, e2e: 10 }

const UNIT_SPEC = /^src\/(.+\/)?__tests__\/.+\.unit\.spec\.[jt]s$/
const JEST_SPEC = /^src\/(.+\/)?__tests__\/.+\.spec\.ts$/
const VITE_SPEC = /^src\/.+\.spec\.tsx?$/
const STOREFRONT_NODE_E2E = /^e2e\/(resolved-style|seo-smoke)\//
// The unit tests each package's runner collects (its testMatch or include);
// a tested package not listed uses vitest's default include
const UNIT_FILES = {
  "apps/backend/": [UNIT_SPEC, /^integration-tests\/bundle\/__tests__\/[^/]+\.unit\.spec\.[jt]s$/],
  "apps/control-plane/": [UNIT_SPEC],
  "packages/sector-packs/": [JEST_SPEC],
  "packages/server-kit/": [JEST_SPEC],
  "apps/panel/": [VITE_SPEC],
  "apps/control-plane-panel/": [VITE_SPEC],
  "packages/admin-ui/": [VITE_SPEC],
  "apps/storefront/": [VITE_SPEC, /^e2e\/(resolved-style|seo-smoke)\/.+\.spec\.ts$/],
}
const VITEST_DEFAULT = [/(^|\/)[^/]+\.(test|spec)\.[cm]?[jt]sx?$/]
// The backend's modules suite runs every script under a module's __tests__
const MODULES_FILE = /^src\/modules\/[^/]+\/__tests__\/.+\.[jt]s$/
const MODULES_DIR = /^src\/modules\/[^/]+\/__tests__\//
const HTTP_SPEC = /^integration-tests\/http\/[^/]+\.spec\.[jt]s$/
const E2E_SPEC = /^e2e\/[^/]+\.e2e\.ts$/
// apps/panel/e2e/playwright.config.ts runs it after every other file (its
// project depends on theirs): picked alone it would pull them all into one job
const E2E_SHOP_WIDE = /product-layout\.e2e\.ts$/
const SNAPSHOT = /^(.*\/)?__snapshots__\/(.+)\.snap$/
const HELPER = /(^|\/)__tests__\//

/** Puts `file` in `into[key]`: a list of files, or "all", which wins. */
function add(into, key, file) {
  if (into[key] === "all") {
    return
  }
  if (file === "all") {
    into[key] = "all"
  } else if (!(into[key] ?? []).includes(file)) {
    into[key] = [...(into[key] ?? []), file]
  }
}

/**
 * The plan for `files` (repository paths), or null when one is not a test.
 * `exists` tells a deleted file: a deleted test leaves nothing to run, a
 * deleted helper runs its suite.
 */
export function planTestOnly(workspaces, files, exists = existsSync) {
  const plan = { unit: {} }
  const owner = (file) =>
    workspaces
      .filter((workspace) => file.startsWith(workspace.dir))
      .sort((a, b) => b.dir.length - a.dir.length)[0]
  for (const file of files) {
    const workspace = owner(file)
    if (!workspace) {
      return null
    }
    const rel = file.slice(workspace.dir.length)
    const there = (path) => exists(`${workspace.dir}${path}`)
    const unit = (path) => workspace.tested && add(plan.unit, workspace.name, path)
    const backend = workspace.dir === "apps/backend/"
    const controlPlane = workspace.dir === "apps/control-plane/"
    const unitRules = UNIT_FILES[workspace.dir] ?? VITEST_DEFAULT
    // A snapshot stands for its spec
    const snapshot = SNAPSHOT.exec(rel)
    const spec = snapshot ? `${snapshot[1] ?? ""}${snapshot[2]}` : rel

    if ((backend || controlPlane) && HTTP_SPEC.test(rel)) {
      if (there(rel)) {
        add(plan, backend ? "http" : "control-plane", rel)
      }
    } else if (unitRules.some((rule) => rule.test(spec))) {
      if (there(spec)) {
        unit(spec)
        if (backend && MODULES_FILE.test(spec)) {
          add(plan, "modules", spec)
        }
      }
    } else if (backend && MODULES_FILE.test(rel)) {
      if (there(rel)) {
        add(plan, "modules", rel)
      }
    } else if ((backend || controlPlane) && rel.startsWith("integration-tests/")) {
      if (rel.startsWith("integration-tests/bundle/__tests__/")) {
        unit("all")
      } else if (backend) {
        // Setup, template, bundling, helpers and fixtures: any HTTP or modules
        // spec may read them
        add(plan, "http", "all")
        add(plan, "modules", "all")
      } else {
        add(plan, "control-plane", "all")
      }
    } else if (workspace.dir === "apps/panel/" && rel.startsWith("e2e/")) {
      if (!E2E_SPEC.test(rel) || E2E_SHOP_WIDE.test(rel)) {
        add(plan, "e2e", "all")
      } else if (there(rel)) {
        add(plan, "e2e", rel)
      }
    } else if (HELPER.test(rel)) {
      unit("all")
      if (backend && MODULES_DIR.test(rel)) {
        add(plan, "modules", "all")
      }
    } else if (workspace.dir === "apps/storefront/" && STOREFRONT_NODE_E2E.test(rel)) {
      unit("all")
    } else if (!rel.startsWith("e2e/")) {
      return null
    }
    // Any other e2e/ file (the storefront's and the control plane panel's
    // browser tests) has no CI job; static still lints and typechecks it
  }
  return plan
}

// "backend changed", "storefront+packages changed": the job's group, unsharded
const changedJob = (group) =>
  `${GROUPS.map((job) => job.split(" ")[0]).find((job) => job.split("+").includes(group))} changed`

/** The matrices of ci.yml for `plan`. */
export function matricesOf(plan) {
  const unit = new Set()
  for (const [name, files] of Object.entries(plan.unit)) {
    const group = OWN_GROUP[name] ?? "packages"
    if (group === "backend" && files === "all") {
      // The whole backend: its usual shards
      GROUPS.filter((job) => job.startsWith("backend ")).forEach((job) => unit.add(job))
    } else {
      unit.add(changedJob(group))
    }
  }
  const order = (job) => GROUPS.findIndex((group) => job.startsWith(group.split(" ")[0]))
  const units = [...unit].sort((a, b) => order(a) - order(b) || a.localeCompare(b))

  const whole = (key) => plan[key] === "all" || plan[key].length > MAX_FILES[key]
  const integration = []
  if (plan.http) {
    integration.push(whole("http") ? "@http" : "HTTP changed files")
  }
  if (plan.modules) {
    integration.push(plan.modules === "all" ? "modules" : "modules changed files")
  }
  if (plan["control-plane"]) {
    integration.push(whole("control-plane") ? "@control plane" : "control plane changed files")
  }
  const e2e = !plan.e2e ? [] : whole("e2e") ? ["1", "2"] : ["changed"]
  return { unit: units, integration, e2e }
}

/**
 * `--args <part> [package]`: the test runner's arguments, one a line; "all"
 * when the part runs whole; nothing when it does not run. Jest gets exact
 * paths (`--runTestsByPath`: its plain arguments are regular expressions, and
 * route folders such as `[id]` are character classes there); vitest and
 * Playwright take the paths as they are.
 */
export function argsOf(plan, part, jest) {
  const files = plan[part]
  if (files === undefined) {
    return []
  }
  if (files === "all") {
    return ["all"]
  }
  return jest ? ["--runTestsByPath", ...files] : files
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--args") {
    const plan = { unit: {}, ...JSON.parse(process.env.CI_ONLY || "{}") }
    const [part, name] = process.argv.slice(3)
    let args
    if (part === "unit") {
      const workspace = readWorkspaces(process.cwd()).find((each) => each.name === name)
      args = argsOf(plan.unit, name, workspace?.jest ?? false)
    } else {
      args = argsOf(plan, part, part !== "e2e")
    }
    process.stdout.write(args.map((arg) => `${arg}\n`).join(""))
  } else {
    const files = readFileSync(0, "utf8").split("\n").filter(Boolean)
    const plan = planTestOnly(readWorkspaces(process.cwd()), files)
    if (plan) {
      const { unit, integration, e2e } = matricesOf(plan)
      const lines = [unit, integration, e2e, plan].map((value) => JSON.stringify(value))
      process.stdout.write(`${lines.join("\n")}\n`)
    }
  }
}
