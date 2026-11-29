import { z } from "@medusajs/framework/zod"
import { isFilled } from "./completeness"

/**
 * Translatable text inside a JSON document (adr/0089 Ek C5): the schemas a
 * document is checked with mark their text leaves (`translatable`), and
 * `textSlotsOf` walks a checked value with its schema to list the texts it
 * holds, each at its path. The structure around them (ids, order, images,
 * switches, record links) is the source's and has no language.
 */

/** What a leaf holds: a line of plain text, a rich text document, or an address. */
export type SlotKind = "text" | "doc" | "url"

export interface SlotMeta {
  kind: SlotKind
}

/** The text leaves' schemas; a refined copy of a marked schema reads as marked (zod's parent). */
export const translatableRegistry = z.registry<SlotMeta>()

/** Marks `schema` as a translatable leaf of `kind`; returns it unchanged. */
export function translatable<S extends z.ZodType>(schema: S, kind: SlotKind = "text"): S {
  translatableRegistry.add(schema, { kind })
  return schema
}

export type SlotPath = readonly (string | number)[]

/** A text the source holds at `path`, which every language must give or leave out. */
export interface TextSlot {
  path: SlotPath
  kind: SlotKind
  /**
   * Its schema has no optional, nullable or default around it: the part it
   * sits in cannot be drawn without it.
   */
  required: boolean
  /** How a language without it reads: `null` (nullable) or the key removed (optional). */
  absent: "null" | "delete"
  /** The leaf's own schema: a language's value is checked with it. */
  schema: z.ZodType
  /** The source's value. */
  source: unknown
}

interface ZodInternals {
  _zod: {
    def: {
      type: string
      innerType?: z.ZodType
      in?: z.ZodType
      out?: z.ZodType
      getter?: () => z.ZodType
      shape?: Record<string, z.ZodType>
      element?: z.ZodType
      options?: z.ZodType[]
      valueType?: z.ZodType
      left?: z.ZodType
      right?: z.ZodType
    }
    propValues?: Record<string, Set<unknown>>
  }
}

const internals = (schema: z.ZodType): ZodInternals["_zod"] =>
  (schema as unknown as ZodInternals)._zod

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const OPTIONAL = new Set(["optional", "nullable", "default", "prefault", "catch"])
const WRAPPERS = new Set([...OPTIONAL, "readonly", "nonoptional"])

/** The member of a union a value was checked by: by its discriminating keys, else by a check. */
function memberOf(options: readonly z.ZodType[], value: unknown): z.ZodType | undefined {
  if (isRecord(value)) {
    const byProps = options.filter((option) => {
      const props = internals(option).propValues
      return (
        !!props &&
        Object.keys(props).length > 0 &&
        Object.entries(props).every(([key, values]) => values.has(value[key]))
      )
    })
    if (byProps.length === 1) {
      return byProps[0]
    }
  }
  return options.find((option) => option.safeParse(value).success)
}

interface Walk {
  optional: boolean
  absent: "null" | "delete"
}

function walk(schema: z.ZodType, value: unknown, path: SlotPath, at: Walk, out: TextSlot[]): void {
  const meta = translatableRegistry.get(schema)
  if (meta) {
    if (isFilled(value)) {
      out.push({
        path,
        kind: meta.kind,
        required: !at.optional,
        absent: at.absent,
        schema,
        source: value,
      })
    }
    return
  }
  const def = internals(schema).def
  if (WRAPPERS.has(def.type) && def.innerType) {
    const optional = OPTIONAL.has(def.type)
    walk(
      def.innerType,
      value,
      path,
      {
        optional: at.optional || optional,
        absent: def.type === "optional" && !at.optional ? "delete" : optional ? "null" : at.absent,
      },
      out
    )
    return
  }
  const fresh: Walk = { optional: false, absent: "null" }
  switch (def.type) {
    case "pipe": {
      // A transform after a schema reads by the schema; a preprocess (a transform first) by what follows
      const side = def.in && internals(def.in).def.type === "transform" ? def.out : def.in
      if (side) walk(side, value, path, at, out)
      return
    }
    case "lazy":
      if (def.getter) walk(def.getter(), value, path, at, out)
      return
    case "object":
      if (isRecord(value) && def.shape) {
        for (const [key, field] of Object.entries(def.shape)) {
          if (key in value) walk(field, value[key], [...path, key], fresh, out)
        }
      }
      return
    case "array":
      if (Array.isArray(value) && def.element) {
        const element = def.element
        value.forEach((item: unknown, index) => {
          walk(element, item, [...path, index], fresh, out)
        })
      }
      return
    case "record":
      if (isRecord(value) && def.valueType) {
        for (const [key, item] of Object.entries(value)) {
          walk(def.valueType, item, [...path, key], fresh, out)
        }
      }
      return
    case "union": {
      const member = memberOf(def.options ?? [], value)
      if (member) walk(member, value, path, at, out)
      return
    }
    case "intersection":
      if (def.left) walk(def.left, value, path, at, out)
      if (def.right) walk(def.right, value, path, at, out)
      return
    default:
      return
  }
}

/** The texts `value` (checked by `schema`) holds, in document order; empty ones are not slots. */
export function textSlotsOf(schema: z.ZodType, value: unknown): TextSlot[] {
  const out: TextSlot[] = []
  walk(schema, value, [], { optional: false, absent: "null" }, out)
  return out
}

/** A slot's key in a text map: its path joined with dots (`slides.0.heading`). */
export const slotKey = (path: SlotPath): string => path.join(".")

/** `value` with `path` set to `next` (or removed, `next` undefined); copies only along the path. */
export function withValueAt(value: unknown, path: SlotPath, next: unknown): unknown {
  if (path.length === 0) {
    return next
  }
  const [head, ...rest] = path
  if (Array.isArray(value) && typeof head === "number") {
    const copy: unknown[] = [...(value as unknown[])]
    copy[head] = withValueAt(copy[head], rest, next)
    return copy
  }
  if (isRecord(value)) {
    const key = String(head)
    if (rest.length === 0 && next === undefined) {
      return Object.fromEntries(Object.entries(value).filter(([own]) => own !== key))
    }
    return { ...value, [key]: withValueAt(value[key], rest, next) }
  }
  return value
}
