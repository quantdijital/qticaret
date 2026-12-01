/**
 * Runs once when the server starts (Next's instrumentation hook). Deployed
 * (F16, the storefront image), the settings are checked here, before the
 * first request: a missing or malformed one stops the process with every
 * problem named (lib/env.ts), never a value, instead of a server that
 * answers each page with an error. Not while `next build` runs: the image
 * is built without any shop's settings. Development is unchanged: there
 * the first request reads them, as before.
 */
export async function register(): Promise<void> {
  if (
    process.env["NEXT_RUNTIME"] === "nodejs" &&
    process.env.NODE_ENV === "production" &&
    process.env["NEXT_PHASE"] !== "phase-production-build"
  ) {
    const { checkStorefrontEnvAtStart } = await import("./lib/env-start")
    checkStorefrontEnvAtStart()
  }
}
