import type { Capability } from "@/features/auth/api/staff"
import { featureLock } from "@/features/settings/api/features"
import type { ExtensionFacts, Reading } from "./facts"
import { readExtension } from "./readers"
import type { ExtensionCategory, ExtensionEntry } from "./registry"
import { EXTENSIONS } from "./registry"

/**
 * Where an entry stands: `on`, `off`, `attention` (running or meant to,
 * but the shop must act), `not_in_package` (the package does not grant
 * it), `tool` (no state of its own), `loading` (a source has not answered).
 */
export type ExtensionStatus = "on" | "off" | "attention" | "not_in_package" | "tool" | "loading"

/**
 * Why a switch is held: `platform` (the platform's word, foreign sales
 * before the legal steps), `owner_only` (the owner's alone, someone else
 * signed in). The same rules as Ayarlar > Özellikler (`featureLock`).
 */
export type ExtensionLock = "platform" | "owner_only" | null

/**
 * The row's control: a switch; `connect`, `complete`, `manage` open the
 * detail; `upgrade` the package; `start` a tool not used yet.
 */
export type ExtensionControl = "switch" | "connect" | "complete" | "manage" | "upgrade" | "start"

export interface ExtensionView {
  entry: ExtensionEntry
  /** Null while loading. */
  reading: Reading | null
  status: ExtensionStatus
  lock: ExtensionLock
  control: ExtensionControl
}

export interface Viewer {
  isOwner: boolean
  can: (capability: Capability) => boolean
}

function lockOf(entry: ExtensionEntry, facts: ExtensionFacts, isOwner: boolean) {
  const feature = entry.flag ? facts.features?.find((each) => each.key === entry.flag) : undefined
  return feature ? featureLock(feature, isOwner) : null
}

function controlOf(
  entry: ExtensionEntry,
  status: ExtensionStatus,
  reading: Reading | null
): ExtensionControl {
  if (status === "not_in_package") {
    return "upgrade"
  }
  // Held by the platform: a switch that cannot turn yet, its reason beside it
  if (reading?.platformLock) {
    return "switch"
  }
  if (entry.kind === "switch") {
    // A switch that needs its form first, or a marketplace without its account
    return reading?.incomplete || (status === "attention" && entry.credential)
      ? "complete"
      : "switch"
  }
  if (entry.kind === "connect") {
    return status === "off" ? "connect" : status === "attention" ? "complete" : "manage"
  }
  return status === "attention" ? "complete" : status === "off" ? "start" : "manage"
}

/** One entry's view for this viewer; null when it is not offered here. */
export function viewOf(
  entry: ExtensionEntry,
  facts: ExtensionFacts,
  viewer: Viewer
): ExtensionView | null {
  if (entry.needs && !viewer.can(entry.needs)) {
    return null
  }
  const read = readExtension(entry, facts)
  if (read === "hidden") {
    return null
  }
  const flagLock = lockOf(entry, facts, viewer.isOwner)
  const status: ExtensionStatus =
    flagLock === "not_in_package"
      ? "not_in_package"
      : read === null
        ? "loading"
        : read.attention
          ? "attention"
          : read.on === null
            ? "tool"
            : read.on
              ? "on"
              : "off"
  const lock: ExtensionLock =
    flagLock === "platform" || flagLock === "owner_only"
      ? flagLock
      : read?.platformLock
        ? "platform"
        : null
  return { entry, reading: read, status, lock, control: controlOf(entry, status, read) }
}

/** Every entry this viewer is offered, in the registry's order. */
export function viewsOf(
  facts: ExtensionFacts,
  viewer: Viewer,
  entries: readonly ExtensionEntry[] = EXTENSIONS
): ExtensionView[] {
  return entries
    .map((entry) => viewOf(entry, facts, viewer))
    .filter((view): view is ExtensionView => view !== null)
}

/** Whether a switch may be turned by this viewer now. */
export const canSwitch = (view: ExtensionView): boolean =>
  view.control === "switch" && view.lock === null && view.reading !== null

/** Running: on, or on with something to finish. */
export const isRunning = (view: ExtensionView): boolean =>
  view.status === "on" || view.status === "attention"

export interface ExtensionCounts {
  on: number
  attention: number
  notInPackage: number
  total: number
}

export function countsOf(views: readonly ExtensionView[]): ExtensionCounts {
  return {
    on: views.filter((view) => view.status === "on").length,
    attention: views.filter((view) => view.status === "attention").length,
    notInPackage: views.filter((view) => view.status === "not_in_package").length,
    total: views.length,
  }
}

/** The views by category, in the categories' order; an empty category left out. */
export function byCategory(
  views: readonly ExtensionView[],
  order: readonly ExtensionCategory[]
): { category: ExtensionCategory; views: ExtensionView[] }[] {
  return order
    .map((category) => ({
      category,
      views: views.filter((view) => view.entry.category === category),
    }))
    .filter((group) => group.views.length > 0)
}
