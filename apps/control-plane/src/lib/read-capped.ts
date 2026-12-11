/** An answer's bytes up to `max`; null past it (the rest is not read). */
export async function readCapped(response: Response, max: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get("content-length") ?? "")
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  if (response.body === null) {
    return Buffer.alloc(0)
  }
  const chunks: Buffer[] = []
  let size = 0
  // Leaving the loop early cancels the stream: the rest is never read
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > max) {
      return null
    }
    chunks.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength))
  }
  return Buffer.concat(chunks, size)
}
