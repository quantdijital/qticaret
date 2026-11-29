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

/**
 * Wraps a module service's `list<Model>` and `listAndCount<Model>` so they
 * see source rows only (`sourceRowsOnly`). Called once, from the service's
 * constructor, with the plural names Medusa gave the model's methods.
 */
export function listSourceRowsOnly(service: object, plurals: readonly string[]): void {
  const target = service as Record<string, ListMethod>
  for (const plural of plurals) {
    for (const name of [`list${plural}`, `listAndCount${plural}`]) {
      const original = target[name]
      if (typeof original !== "function") {
        throw new Error(`${name} is not a method of the service`)
      }
      const bound = original.bind(service)
      target[name] = (filters, config, sharedContext) =>
        bound(sourceRowsOnly(filters), config, sharedContext)
    }
  }
}
