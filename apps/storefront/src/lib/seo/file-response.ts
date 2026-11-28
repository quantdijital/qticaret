import { NextResponse } from "next/server"
import { isStaticFile } from "./paths"

/**
 * A file's name (`isFileName`): the file itself to GET and HEAD where one
 * lives (`isStaticFile`), else a bare 404, never the catch-all page (a
 * page carries the root layout's Server Actions, adr/0053 Ek 2026-11-15).
 * No other method is a file's: 405.
 */
export function fileResponse(pathname: string, method: string): Response {
  if (method !== "GET" && method !== "HEAD") {
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } })
  }
  if (isStaticFile(pathname)) {
    return NextResponse.next()
  }
  return new Response(method === "HEAD" ? null : "Not Found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  })
}
