import { MedusaError } from "@medusajs/framework/utils"

/**
 * Keeps a list to source (default language) rows unless it asks for
 * language rows itself (adr/0089 §1): every reader written before
 * languages, `query.graph` included (it lists through the module's
 * `list`/`listAndCount` methods), sees only the Turkish rows it always
 * saw. A list that names `source_id` or `locale` gets what it names.
 */
export function sourceRowsOnly<F>(filters: F): F {
  if (filters === null || filters === undefined) {
    return { source_id: null } as F
  }
  if (typeof filters !== "object" || Array.isArray(filters)) {
    return filters
  }
  const named = filters as Record<string, unknown>
  if ("source_id" in named || "locale" in named) {
    return filters
  }
  return { ...named, source_id: null } as F
}

type ListMethod = (filters?: unknown, config?: unknown, sharedContext?: unknown) => Promise<unknown>

/** A model's method names: Medusa's plural (`ContentEntries`) and singular (`ContentEntry`). */
export type ModelMethods = readonly [plural: string, singular: string]

function methodOf(target: Record<string, ListMethod>, service: object, name: string): ListMethod {
  const original = target[name]
  if (typeof original !== "function") {
    throw new Error(`${name} is not a method of the service`)
  }
  return original.bind(service)
}

/**
 * Wraps a module service's `list<Model>`, `listAndCount<Model>` and
 * `retrieve<Model>` so they see source rows only (`sourceRowsOnly`): a
 * language row's id retrieves nothing (not found), as an unknown id does.
 * Called once, from the service's constructor.
 */
export function listSourceRowsOnly(service: object, models: readonly ModelMethods[]): void {
  const target = service as Record<string, ListMethod>
  for (const [plural, singular] of models) {
    for (const name of [`list${plural}`, `listAndCount${plural}`]) {
      const bound = methodOf(target, service, name)
      target[name] = (filters, config, sharedContext) =>
        bound(sourceRowsOnly(filters), config, sharedContext)
    }
    // The wrapped list: a language row is not among its rows
    const list = methodOf(target, service, `list${plural}`)
    const retrieve = methodOf(target, service, `retrieve${singular}`)
    target[`retrieve${singular}`] = async (id, config, sharedContext) => {
      const found = (await list({ id }, { select: ["id"], take: 1 }, sharedContext)) as unknown[]
      if (found.length === 0) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `${singular} with id: ${String(id)} was not found`
        )
      }
      return retrieve(id, config, sharedContext)
    }
  }
}
