import { ProvisioningError } from "../provisioner"

/**
 * The Docker CLI's argument lists (F16.4), built here only and from
 * checked values (names.ts): an argv array, never a shell string. Values
 * of the shop's environment never appear here: `-e NAME` carries a name,
 * the CLI takes its value from its own environment (docker-cli.ts).
 *
 * Every container the provisioner makes runs hardened: no capability, no
 * privilege gain, a read-only root (a small tmpfs for `/tmp`), memory
 * without swap, CPU and process limits, the image's non-root user, no
 * host path mounted, no published port, never `--privileged`, and no
 * implicit pull (the image must already be on the host).
 */

export interface ContainerLimits {
  /** Docker's memory size (`768m`, `1g`): the limit, swap included (none). */
  memory: string
  /** CPUs (`1.5`). */
  cpus: string
  pids: number
  /** The `/tmp` tmpfs's size (`256m`): counted in the memory limit. */
  tmp: string
}

/** A one-off command: the slowest (bootstrap, samples) within these. */
export const COMMAND_LIMITS: Readonly<ContainerLimits> = {
  memory: "1536m",
  cpus: "1.5",
  pids: 256,
  tmp: "256m",
}

const SIZE = /^[1-9][0-9]{0,5}[mg]$/
const CPUS = /^(?:[1-9][0-9]?|0)(?:\.[0-9]{1,2})?$/
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/
const LABEL_KEY = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/
const LABEL_VALUE = /^[A-Za-z0-9_.-]{1,128}$/
const DOCKER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/
/** The image's own user (infra/docker/backend.Dockerfile `USER node`, uid 1000). */
export const IMAGE_USER = "node"
/**
 * Its home on a small tmpfs of its own: Medusa's CLI keeps its settings
 * there (`~/.config/medusa`), and the root is read-only.
 */
export const IMAGE_HOME_TMPFS =
  "/home/node:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000,mode=0700"

const invalid = (): never => {
  throw new ProvisioningError("provisioning.docker_argument_invalid")
}

export function hardeningArgs(limits: ContainerLimits, user: string): string[] {
  if (
    !SIZE.test(limits.memory) ||
    !SIZE.test(limits.tmp) ||
    !CPUS.test(limits.cpus) ||
    Number(limits.cpus) <= 0 ||
    !Number.isInteger(limits.pids) ||
    limits.pids < 16 ||
    limits.pids > 4096 ||
    !/^[a-z_][a-z0-9_-]{0,31}$|^[1-9][0-9]{0,9}(?::[1-9][0-9]{0,9})?$/.test(user)
  ) {
    invalid()
  }
  return [
    "--user",
    user,
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges=true",
    "--read-only",
    "--tmpfs",
    `/tmp:rw,nosuid,nodev,noexec,size=${limits.tmp}`,
    "--memory",
    limits.memory,
    "--memory-swap",
    limits.memory,
    "--cpus",
    limits.cpus,
    "--pids-limit",
    String(limits.pids),
  ]
}

export function labelArgs(labels: Record<string, string>): string[] {
  return Object.entries(labels).flatMap(([key, value]) => {
    if (!LABEL_KEY.test(key) || !LABEL_VALUE.test(value)) {
      invalid()
    }
    return ["--label", `${key}=${value}`]
  })
}

/** `-e NAME` per variable: the name only, its value from the CLI's environment. */
export function envNameArgs(names: readonly string[]): string[] {
  return names.flatMap((name) => {
    if (!ENV_NAME.test(name)) {
      invalid()
    }
    return ["-e", name]
  })
}

export interface CommandRun {
  name: string
  image: string
  network: string
  /** The shop's own network too (its events Redis), when it has one. */
  shopNetwork?: string
  labels: Record<string, string>
  envNames: readonly string[]
  /** The document goes in on stdin (`plan-import`, `apply-profile`). */
  stdin: boolean
  /** Medusa CLI's arguments (local/commands.ts `argvOf`). */
  medusa: readonly string[]
  limits: ContainerLimits
  /**
   * Its time limit inside the container (coreutils `timeout`, SIGKILL 10 s
   * after): it holds even when the control plane cannot remove it.
   */
  timeoutSeconds: number
}

/**
 * A one-off command: removed when it exits (`--rm`), its output only to
 * the caller and never kept by Docker (`--log-driver none`: the owner's
 * invitation link is in one), on the platform network to reach Postgres.
 */
export function commandRunArgs(run: CommandRun): string[] {
  if (
    !DOCKER_NAME.test(run.name) ||
    !DOCKER_NAME.test(run.network) ||
    (run.shopNetwork !== undefined && !DOCKER_NAME.test(run.shopNetwork))
  ) {
    invalid()
  }
  if (
    !Number.isInteger(run.timeoutSeconds) ||
    run.timeoutSeconds < 10 ||
    run.timeoutSeconds > 7200
  ) {
    invalid()
  }
  for (const arg of run.medusa) {
    // argvOf's own, after the image (Docker never reads them); no NUL or line break
    if (arg.length === 0 || /[\0\n\r]/.test(arg)) {
      invalid()
    }
  }
  return [
    "run",
    "--rm",
    ...(run.stdin ? ["-i"] : []),
    "--name",
    run.name,
    "--pull",
    "never",
    "--log-driver",
    "none",
    "--network",
    run.network,
    ...(run.shopNetwork === undefined ? [] : ["--network", run.shopNetwork]),
    "--stop-timeout",
    "10",
    ...hardeningArgs(run.limits, IMAGE_USER),
    "--tmpfs",
    IMAGE_HOME_TMPFS,
    ...labelArgs(run.labels),
    ...envNameArgs(run.envNames),
    run.image,
    "timeout",
    "--kill-after=10",
    String(run.timeoutSeconds),
    "medusa",
    ...run.medusa,
  ]
}

/** The image's labels (its release: `org.opencontainers.image.version`, `.revision`). */
export function imageLabelsArgs(image: string): string[] {
  return ["image", "inspect", "--format", "{{json .Config.Labels}}", image]
}

/** A container removed whatever its state (a command past its time limit). */
export function forceRemoveArgs(name: string): string[] {
  if (!DOCKER_NAME.test(name)) {
    invalid()
  }
  return ["rm", "--force", "--volumes", name]
}

/** The ids of the containers carrying every one of `labels`, running or not. */
export function idsByLabelsArgs(labels: Record<string, string>): string[] {
  // Short ids (12 hex): usable as names below
  return ["ps", "--all", "--quiet", ...labelFilters(labels)]
}

/** The id of the container named exactly `name`, if any. */
export function idsByNameArgs(name: string): string[] {
  if (!DOCKER_NAME.test(name)) {
    invalid()
  }
  return ["ps", "--all", "--quiet", "--no-trunc", "--filter", `name=^/${name}$`]
}

/** A network's or volume's name if it exists (exit 0 and nothing: it does not). */
export function nameListArgs(kind: "network" | "volume", name: string): string[] {
  if (!DOCKER_NAME.test(name)) {
    invalid()
  }
  return [kind, "ls", "--quiet", "--filter", `name=^${name}$`]
}

/** Every non-empty line counts: an id this code cannot read is still a container. */
export const countedLines = (stdout: string): number =>
  stdout.split("\n").filter((line) => line.trim() !== "").length

/** Whether the daemon logs request bodies (a create's environment among them). */
export const daemonDebugArgs = (): string[] => ["info", "--format", "{{json .Debug}}"]

function labelFilters(labels: Record<string, string>): string[] {
  return Object.entries(labels).flatMap(([key, value]) => {
    if (!LABEL_KEY.test(key) || !LABEL_VALUE.test(value)) {
      invalid()
    }
    return ["--filter", `label=${key}=${value}`]
  })
}

/**
 * The containers carrying every one of `labels`, running or not, as
 * `name<TAB>label value…` lines (`listedContainers`).
 */
export function listByLabelsArgs(labels: Record<string, string>): string[] {
  return [
    "ps",
    "--all",
    "--no-trunc",
    ...labelFilters(labels),
    "--format",
    '{{.Names}}\t{{.State}}\t{{.Label "com.quantticaret.role"}}',
  ]
}

export interface Listed {
  name: string
  state: string
  role: string
}

/**
 * `listByLabelsArgs`'s output read back; a line not shaped so is left out
 * (a reader of states only: whether any container exists is `countedLines`'s).
 */
export function listedContainers(stdout: string): Listed[] {
  return stdout
    .split("\n")
    .map((line) => line.trim().split("\t"))
    .filter(
      (parts): parts is [string, string, string] =>
        parts.length === 3 &&
        DOCKER_NAME.test(parts[0] ?? "") &&
        /^[a-z]+$/.test(parts[1] ?? "") &&
        /^[a-z]+$/.test(parts[2] ?? "")
    )
    .map(([name, state, role]) => ({ name, state, role }))
}
