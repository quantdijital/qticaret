import { StorefrontEnvError, parseStorefrontEnv } from "./env"
import type { StorefrontEnv } from "./env"

/**
 * The deployed server's start check (`instrumentation.ts`): the settings
 * parsed once; when they do not hold, the problems (names and rules, never
 * a value) go to stderr and the process ends with 1, so the container
 * stops and its restart policy and logs show why. Anything else is thrown.
 */
export function checkStorefrontEnvAtStart(
  source: Record<string, string | undefined> = process.env,
  exit: (code: number) => never = (code) => process.exit(code),
  log: (line: string) => void = (line) => {
    process.stderr.write(`${line}\n`)
  }
): StorefrontEnv {
  try {
    return parseStorefrontEnv(source)
  } catch (error) {
    if (error instanceof StorefrontEnvError) {
      log(error.message)
      return exit(1)
    }
    throw error
  }
}
