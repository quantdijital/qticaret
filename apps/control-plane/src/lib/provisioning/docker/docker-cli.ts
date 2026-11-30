import { execFile } from "node:child_process"
import { ProvisioningError } from "../provisioner"

/**
 * How the control plane talks to Docker (F16.4): the `docker` CLI, run
 * without a shell with an argv array (args.ts), never the Engine API from
 * here. Reaching the daemon at all is root-equivalent on the host (the
 * socket or the `docker` group): the control plane's user is trusted
 * with the host, and everything it hands Docker is built from checked
 * ids (names.ts), never from text a shop chose.
 *
 * The CLI gets a small environment of its own: where the daemon is
 * (`DOCKER_HOST`, `DOCKER_CONFIG`, `DOCKER_CONTEXT`, its TLS files), PATH,
 * HOME, and for `run` the shop's variables, which `-e NAME` hands to the
 * container by name. Nothing else of the control plane's environment (its
 * own database URL, keys) reaches the CLI or a container.
 */

const PASSED = [
  "DOCKER_HOST",
  "DOCKER_CONFIG",
  "DOCKER_CONTEXT",
  "DOCKER_CERT_PATH",
  "DOCKER_TLS_VERIFY",
] as const

// What the CLI (a dynamically linked Go program) reads itself: a shop's variable never
// takes one of these names (review L4: the loader's too)
const CLI_OWN =
  /^(?:DOCKER_.*|BUILDKIT_.*|GO[A-Z0-9_]*|(?:HTTPS?|NO|ALL)_PROXY|PATH|HOME|TMPDIR|LD_.*|GCONV_PATH|SSL_CERT_.*)$/

/** The CLI's own environment, without any shop's variable. */
export function cliBaseEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {
    PATH: source["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: source["HOME"] ?? "/nonexistent",
  }
  for (const name of PASSED) {
    const value = source[name]
    if (value !== undefined) {
      env[name] = value
    }
  }
  return env
}

/**
 * The CLI's environment for a `run` carrying the shop's variables, and
 * their names for `-e`. Refused when a shop's variable would bend the CLI.
 */
export function cliRunEnv(
  shopEnv: Record<string, string>,
  source: NodeJS.ProcessEnv = process.env
): { env: Record<string, string>; names: string[] } {
  const names = Object.keys(shopEnv).sort()
  if (names.some((name) => CLI_OWN.test(name))) {
    throw new ProvisioningError("provisioning.env_value_invalid")
  }
  return { env: { ...cliBaseEnv(source), ...shopEnv }, names }
}

export interface DockerAnswer {
  code: number | null
  stdout: string
}

const OUTPUT_BYTES = 1024 * 1024

/**
 * One short CLI call (inspect, list, remove, create): its exit code and
 * stdout. Its stderr is never returned or logged, only its code: an error
 * of the daemon may quote what it was given.
 */
export function docker(
  bin: string,
  args: readonly string[],
  timeoutMs = 60_000,
  /** A `run`'s: `cliRunEnv`'s, the shop's values for `-e NAME`. */
  env: Record<string, string> = cliBaseEnv()
): Promise<DockerAnswer> {
  return new Promise((resolve) => {
    execFile(
      bin,
      [...args],
      {
        env,
        shell: false,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: OUTPUT_BYTES,
        encoding: "utf8",
        windowsHide: true,
      },
      (error, stdout) => {
        if (!error) {
          resolve({ code: 0, stdout })
          return
        }
        const code = (error as { code?: unknown }).code
        resolve({ code: typeof code === "number" ? code : null, stdout })
      }
    )
  })
}

/** A call that must succeed, else the provisioner's own code (never Docker's words). */
export async function dockerOk(
  bin: string,
  args: readonly string[],
  code: string,
  timeoutMs?: number
): Promise<string> {
  const answer = await docker(bin, args, timeoutMs)
  if (answer.code !== 0) {
    throw new ProvisioningError(code)
  }
  return answer.stdout
}
