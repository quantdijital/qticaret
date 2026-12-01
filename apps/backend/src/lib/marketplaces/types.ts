import { z } from "@medusajs/framework/zod"

/**
 * What every marketplace channel shares (docs/entegrasyonlar/pazaryeri-
 * standardi.md §4): its ids as text, its markets, a category's attributes
 * as the cache keeps them. A channel's client turns its own answers into
 * these (Trendyol: `trendyol/catalog.ts`).
 */

/**
 * A marketplace's id as text: Amazon's product types are words
 * (`KNIFE`), other channels' ids may not fit 32 bits.
 */
export type RemoteId = string

// Starts with a letter or digit: never `__proto__` as a map's key
export const REMOTE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/

export const remoteIdSchema = z.string().trim().regex(REMOTE_ID_PATTERN)

/** The marketplace within a channel (Amazon DE, FR…); the Turkish channels have one. */
export const DEFAULT_MARKET = "default"

export interface RemoteValue {
  id: RemoteId
  name: string
}

/** One attribute of a marketplace category, as the cache keeps it and the panel shows it. */
export interface RemoteAttribute {
  id: RemoteId
  name: string
  required: boolean
  allow_custom: boolean
  varianter: boolean
  slicer: boolean
  values: RemoteValue[]
}

/** A category as the cache keeps it: its full path for searching, whether products go in it. */
export interface CategoryRow {
  remote_id: RemoteId
  parent_remote_id: RemoteId | null
  name: string
  path: string
  leaf: boolean
}
