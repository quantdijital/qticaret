/**
 * The control plane's answers read with a size cap. Kept apart from
 * `pull.ts` so a caller (the e-mail relay) reads an answer without loading
 * the plan document's workflows.
 */

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** The answer's bytes, at most `limit`; null past it (the rest is not read). */
export async function readCappedBytes(response: Response, limit: number): Promise<Buffer | null> {
  const reader = response.body?.getReader()
  if (!reader) {
    return Buffer.alloc(0)
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/** The answer's text, at most `limit` bytes; null past it (the rest is not read). */
export async function readCapped(response: Response, limit: number): Promise<string | null> {
  return (await readCappedBytes(response, limit))?.toString("utf8") ?? null
}
