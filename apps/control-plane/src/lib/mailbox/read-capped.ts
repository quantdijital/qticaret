/**
 * A provider's answer read with a size cap (docs/27 M7 review D5): the
 * mail server is ours, but a broken or hijacked one must not fill the
 * control plane's memory. The bytes past `limit` are not read.
 */

/** The answer's text, at most `limit` bytes; null past it. */
export async function readCapped(response: Response, limit: number): Promise<string | null> {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()
  if (!reader) {
    return ""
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
  return Buffer.concat(chunks).toString("utf8")
}
