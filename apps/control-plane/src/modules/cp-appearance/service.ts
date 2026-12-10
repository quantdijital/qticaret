import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import { CP_APPEARANCE_PENDING_MAX } from "@qticaret/types/control-plane"
import type {
  CpAppearanceImageKind,
  CpAppearanceSettings,
  SupportImageType,
} from "@qticaret/types/control-plane"
import { CpAppearance } from "./models/cp-appearance"
import { CpAppearanceImage } from "./models/cp-appearance-image"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

const rowsOf = async <T>(db: Executor, sql: string, params: unknown[]): Promise<T[]> =>
  (await db.execute(sql, params)) as T[]

/** Every write to the look and its images, one at a time (released with the transaction). */
const lockAppearance = (db: Executor) =>
  db.execute("SELECT pg_advisory_xact_lock(hashtext(?))", ["cp_appearance"])

const reader = (context: Context) => context.manager as Executor
const writer = (context: Context) => context.transactionManager as Executor

/** The stored look, with who saved it and when. */
export type AppearanceRow = CpAppearanceSettings & {
  updated_by: string | null
  updated_at: Date | string
}

export interface ImageRow {
  id: string
  kind: CpAppearanceImageKind
  mime_type: SupportImageType
  width: number
  height: number
}

export type ImageData = ImageRow & { data: Buffer }

export interface AddImageInput {
  kind: CpAppearanceImageKind
  mimeType: SupportImageType
  width: number
  height: number
  data: Buffer
  uploadedBy: string
  now: Date | string
}

const SETTINGS = `brand_color, radius, density, mode, sidebar, sidebar_mode, surface,
  logo_light_id, logo_dark_id, favicon_id`
const IMAGE = `id, kind, mime_type, width, height`
const SLOTS = { logo_light_id: "logo_light", logo_dark_id: "logo_dark", favicon_id: "favicon" }
const PENDING_TTL_MS = 24 * 60 * 60 * 1000

// An image no saved look names: uploaded for a preview, replaced, or never chosen
const UNUSED = `NOT EXISTS (SELECT 1 FROM cp_appearance a WHERE a.deleted_at IS NULL
  AND i.id IN (coalesce(a.logo_light_id, ''), coalesce(a.logo_dark_id, ''), coalesce(a.favicon_id, '')))`

async function upsert(db: Executor, settings: CpAppearanceSettings, actor: string | null) {
  await db.execute(
    `INSERT INTO cp_appearance (id, key, ${SETTINGS}, updated_by, created_at, updated_at)
     VALUES (?, 'platform', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(), now())
     ON CONFLICT (key) WHERE deleted_at IS NULL DO UPDATE SET
       brand_color = EXCLUDED.brand_color, radius = EXCLUDED.radius,
       density = EXCLUDED.density, mode = EXCLUDED.mode, sidebar = EXCLUDED.sidebar,
       sidebar_mode = EXCLUDED.sidebar_mode, surface = EXCLUDED.surface,
       logo_light_id = EXCLUDED.logo_light_id, logo_dark_id = EXCLUDED.logo_dark_id,
       favicon_id = EXCLUDED.favicon_id, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [
      generateEntityId(undefined, "cpapr"),
      settings.brand_color,
      settings.radius,
      settings.density,
      settings.mode,
      settings.sidebar,
      settings.sidebar_mode,
      settings.surface,
      settings.logo_light_id,
      settings.logo_dark_id,
      settings.favicon_id,
      actor,
    ]
  )
}

/**
 * The control plane panel's look and its images (adr/0061 Ek 2026-12-10):
 * one row for the platform; images kept here, each written once and never
 * changed (its id is its version), dropped when no saved look names it.
 */
class CpAppearanceModuleService extends MedusaService({ CpAppearance, CpAppearanceImage }) {
  /** The saved look; null when the owner never saved one (the defaults stand). */
  @InjectManager()
  async current(@MedusaContext() sharedContext: Context = {}): Promise<AppearanceRow | null> {
    const [row] = await rowsOf<AppearanceRow>(
      reader(sharedContext),
      `SELECT ${SETTINGS}, updated_by, updated_at FROM cp_appearance
        WHERE key = 'platform' AND deleted_at IS NULL`,
      []
    )
    return row ?? null
  }

  /**
   * The look saved; the one before comes back (null: none). Every image it
   * names must be one kept here for that place (400
   * `cp.appearance_image_unknown`): a logo is never an address elsewhere.
   */
  @InjectTransactionManager()
  async save(
    settings: CpAppearanceSettings,
    actor: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AppearanceRow | null> {
    const db = writer(sharedContext)
    await lockAppearance(db)
    const named = Object.entries(SLOTS).flatMap(([slot, kind]) => {
      const id = settings[slot as keyof typeof SLOTS]
      return id ? [{ id, kind }] : []
    })
    if (named.length > 0) {
      const found = await rowsOf<{ id: string; kind: string }>(
        db,
        `SELECT id, kind FROM cp_appearance_image
          WHERE deleted_at IS NULL AND id IN (${named.map(() => "?").join(", ")})`,
        named.map((each) => each.id)
      )
      const kinds = new Map(found.map((row) => [row.id, row.kind]))
      if (named.some((each) => kinds.get(each.id) !== each.kind)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.appearance_image_unknown")
      }
    }
    const before = await this.current(sharedContext)
    await upsert(db, settings, actor)
    return before
  }

  /** Undo: the look as it was before (none: the defaults again). */
  @InjectTransactionManager()
  async restore(before: AppearanceRow | null, @MedusaContext() sharedContext: Context = {}) {
    const db = writer(sharedContext)
    if (before === null) {
      await db.execute(`DELETE FROM cp_appearance WHERE key = 'platform'`, [])
      return
    }
    await upsert(db, before, before.updated_by)
  }

  /** Of these images, the ones no saved look names now are dropped: how many went. */
  @InjectTransactionManager()
  async dropUnused(ids: string[], @MedusaContext() sharedContext: Context = {}): Promise<number> {
    if (ids.length === 0) {
      return 0
    }
    const db = writer(sharedContext)
    // Security review L3: never beside a save that is about to name one of them
    await lockAppearance(db)
    const rows = await rowsOf<{ id: string }>(
      db,
      `DELETE FROM cp_appearance_image i
        WHERE i.id IN (${ids.map(() => "?").join(", ")}) AND ${UNUSED} RETURNING i.id`,
      ids
    )
    return rows.length
  }

  /**
   * A cleaned image kept, not yet chosen. Unchosen ones past their day go
   * first; at most `CP_APPEARANCE_PENDING_MAX` wait at once (409
   * `cp.appearance_images_pending_full`).
   */
  @InjectTransactionManager()
  async addImage(
    input: AddImageInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ImageRow> {
    const db = writer(sharedContext)
    // A workflow's input arrives serialized: `now` may come as its ISO string
    const now = new Date(input.now)
    await lockAppearance(db)
    await db.execute(`DELETE FROM cp_appearance_image i WHERE i.created_at < ? AND ${UNUSED}`, [
      new Date(now.getTime() - PENDING_TTL_MS),
    ])
    const [pending] = await rowsOf<{ count: number }>(
      db,
      `SELECT count(*)::int AS count FROM cp_appearance_image i
        WHERE i.deleted_at IS NULL AND ${UNUSED}`,
      []
    )
    if ((pending?.count ?? 0) >= CP_APPEARANCE_PENDING_MAX) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "cp.appearance_images_pending_full")
    }
    const [row] = await rowsOf<ImageRow>(
      db,
      `INSERT INTO cp_appearance_image
         (id, kind, mime_type, size, width, height, uploaded_by, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${IMAGE}`,
      [
        generateEntityId(undefined, "cpimg"),
        input.kind,
        input.mimeType,
        input.data.length,
        input.width,
        input.height,
        input.uploadedBy,
        input.data,
        now,
        now,
      ]
    )
    if (!row) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "cp.appearance_image_failed")
    }
    return row
  }

  /** Undo of an upload: the image taken back unless a saved look names it. */
  @InjectTransactionManager()
  async dropImage(id: string, @MedusaContext() sharedContext: Context = {}) {
    const db = writer(sharedContext)
    await lockAppearance(db)
    await db.execute(`DELETE FROM cp_appearance_image i WHERE i.id = ? AND ${UNUSED}`, [id])
  }

  /** An image with its bytes; null for an unknown id. */
  @InjectManager()
  async imageData(
    id: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ImageData | null> {
    const [row] = await rowsOf<ImageData>(
      reader(sharedContext),
      `SELECT ${IMAGE}, data FROM cp_appearance_image WHERE id = ? AND deleted_at IS NULL`,
      [id]
    )
    return row ?? null
  }
}

export default CpAppearanceModuleService
