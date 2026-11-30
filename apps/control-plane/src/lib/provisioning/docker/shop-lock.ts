/**
 * One store operation of a shop at a time in this control plane (F16.4
 * review L5b): writing its store, running its commands and removing its
 * store wait for each other, so a store is never removed while a command
 * that read it starts a container. The control plane is one process (its
 * runs are its workflow engine's), so a lock in memory is enough.
 */
const held = new Map<string, Promise<unknown>>()

export async function withShopLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = held.get(key) ?? Promise.resolve()
  const run = before.catch(() => undefined).then(work)
  const tail = run.catch(() => undefined)
  held.set(key, tail)
  try {
    return await run
  } finally {
    if (held.get(key) === tail) {
      held.delete(key)
    }
  }
}
