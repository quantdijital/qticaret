import type { RuntimeSecrets } from "../vault/tenant-secrets"

/**
 * Where a shop runs, behind one interface (adr/0061 §6.1): the setup's
 * steps live once, in the `provisioning` workflow; what differs between a
 * developer's machine (`LocalProvisioner`) and the server (Docker, F16) is
 * here. The methods are the ADR's; their types are made concrete.
 */

/** The shop as the provisioner sees it: no secret, no personal data. */
export interface ProvisionTarget {
  tenant_id: string
  slug: string
  /**
   * Its Mağaza No (`SHOP_NO_PATTERN`): never changed or reused, so the
   * Docker provisioner names everything of the shop by it (docker/names.ts).
   * Absent only in an undo recorded before it was carried.
   */
  shop_no?: string
  /** The shop backend's port (local: 9200–9299). */
  port: number
  /** `CONTROL_PLANE_PUBLIC_KEYS`: the control plane's published keys, comma-separated. */
  public_keys: string
  /**
   * The images the shop's processes and commands run (F16, its record in
   * the control plane; an upgrade's migration and switch hand the new
   * ones). Absent: the provisioner's configured images. Ignored by a
   * provisioner without images (local).
   */
  images?: ShopImages
}

/** An image as asked for (`ref`) and as this host holds it (`id`, `sha256:` and 64 hex). */
export interface ImageRef {
  ref: string
  id: string
}

/** A shop's two images: its backend's processes and commands, and its storefront. */
export interface ShopImages {
  backend: ImageRef
  storefront: ImageRef
}

/** Images found on this host, with the backend image's release (its OCI labels). */
export interface ResolvedImages extends ShopImages {
  release: BuiltRelease | null
}

/**
 * A provisioner that runs shops from images (Docker; the tests' fake when
 * told): what a shop runs, and switching it to other images. The upgrade
 * and the rollback are built on it (F16, adr/0091 §5).
 */
export interface ImageControl {
  /**
   * The control plane's configured images on this host (a digest-pinned
   * one absent is pulled); `provisioning.image_missing` otherwise.
   */
  configured(): Promise<ResolvedImages>
  /** These images on this host (pulled as `configured`), or `provisioning.image_missing`. */
  resolve(images: ShopImages): Promise<ResolvedImages>
  /** What the shop's running processes and storefront run; null unless all of them run. */
  running(t: ProvisionTarget): Promise<ShopImages | null>
  /**
   * The shop's processes and storefront replaced by ones of `images`, the
   * backend's `/health` and the storefront's answer awaited (the start's
   * waits). Its own events Redis stays. `down_ms`: from the old processes'
   * stop to the new storefront's answer. A failure leaves nothing of the
   * shop running but its events Redis' volume (the start's rollback).
   */
  switchTo(t: ProvisionTarget, images: ShopImages): Promise<{ down_ms: number }>
}

/**
 * The closed list of what may run in a shop (adr/0061 §3.4): no free
 * command. `plan-import` and `apply-profile` hand their document on stdin
 * (the profile holds the company's details: never on a command line);
 * `invite-owner`'s result carries the owner's link, which the caller uses
 * and forgets. `apply-preset` writes a ready-made look into the shop's
 * design (adr/0063 §7, task 2.7), never its demo content. `order-count`
 * (F16.11) counts every order the shop took, before its closing or its
 * setup's removal. `load-samples`
 * loads its pack's sample catalogue, every record marked as a sample.
 * `storefront-key` answers the publishable key of the shop's storefront
 * (made on its first run, the same after; F16, docs/08 "Vitrin imajı").
 */
export type TenantCommand =
  | { name: "migrate" }
  | { name: "bootstrap"; store_name: string }
  | { name: "invite-owner"; email: string }
  | { name: "apply-pack"; pack: string }
  | { name: "plan-import"; document: string }
  | { name: "apply-preset"; pack: string; preset: string }
  | { name: "apply-profile"; document: string }
  | { name: "load-samples"; pack: string }
  | { name: "order-count" }
  | { name: "storefront-key" }

export const TENANT_COMMANDS = [
  "migrate",
  "bootstrap",
  "invite-owner",
  "apply-pack",
  "plan-import",
  "apply-preset",
  "apply-profile",
  "load-samples",
  "order-count",
  "storefront-key",
] as const satisfies readonly TenantCommand["name"][]

/**
 * How a command went. Never its output: only its exit, its time and the
 * one result line it printed (`QT_TENANT_RESULT`, parsed), if any.
 */
export interface CommandResult {
  ok: boolean
  exit_code: number | null
  timed_out: boolean
  duration_ms: number
  result: unknown
}

/**
 * What the provisioner sees of a shop: its secret store, its process and
 * its health. The steps read it to skip what already exists (adr/0061
 * §6.2: a retry runs from the start and skips what is there).
 */
export interface HealthResult {
  /** The shop's runtime secrets are in its store. */
  secrets: boolean
  /** A process this provisioner started is running for it. */
  running: boolean
  /** `/health` answered 200. */
  healthy: boolean
  status: number | null
  latency_ms: number | null
}

/**
 * A backup as `infra/backup/backup.sh`'s manifest summarises it (F15.5,
 * audit 3.2): when, how long, how big, the dump's sha256 and the manifest's
 * file name. No row count, path or personal data: the rest stays in the
 * manifest beside the encrypted files.
 */
export interface BackupSummary {
  manifest: string
  taken_at: string
  seconds: number
  /** The encrypted dump and, when there were any, the encrypted files together. */
  bytes: number
  dump_sha256: string
  files: boolean
}

/** A release as the provisioner can run it: semver and commit (the build's stamp). */
export interface BuiltRelease {
  version: string
  commit: string
}

export interface TenantProvisioner {
  readonly kind: "local" | "docker" | "fake"
  /**
   * The port every shop of this provisioner listens on when it is the same
   * for all (Docker: a shop is reached by its number on the platform
   * network, nothing is published), or null when the `allocate` step gives
   * each shop a port of its own on this machine (local, fake).
   */
  readonly fixedPort: number | null
  /** Shops from images (Docker): what each runs and its switch; absent where shops are no images (local). */
  readonly images?: ImageControl | undefined
  /** The shop's database and its least-privileged role; `created` when this call made the database. */
  ensureDatabase(t: ProvisionTarget): Promise<{ created: boolean }>
  /**
   * The shop's database and role: a setup's compensation, and F16.11's
   * removal and permanent deletion. Never another shop's.
   */
  dropDatabase(t: ProvisionTarget): Promise<void>
  /** The shop's runtime secrets into its own store (local: a 0600 env file). */
  writeRuntimeSecrets(t: ProvisionTarget, secrets: RuntimeSecrets): Promise<void>
  removeRuntimeSecrets(t: ProvisionTarget): Promise<void>
  /** One command of the closed list, without a shell, with a time limit. */
  runTenantCommand(t: ProvisionTarget, cmd: TenantCommand): Promise<CommandResult>
  start(t: ProvisionTarget): Promise<void>
  /** Stops only a process this provisioner started for the shop. */
  stop(t: ProvisionTarget): Promise<void>
  probe(t: ProvisionTarget): Promise<HealthResult>
  /**
   * The shop's database (and its own files) encrypted to the backup
   * recipients with `infra/backup/backup.sh` (audit 3.2). Opening one needs
   * the offline key: restore is the runbook's, never the provisioner's.
   */
  backup(t: ProvisionTarget): Promise<BackupSummary>
  /**
   * F16.11: the shop's backups deleted for good (a removed setup, a closed
   * shop past its retention window). Not while a backup runs.
   */
  removeBackups(t: ProvisionTarget): Promise<void>
  /**
   * The release this provisioner would start the shop on (audit 3.1);
   * null when it cannot tell. Local: the compiled backend's `release.json`.
   */
  availableRelease(t: ProvisionTarget): Promise<BuiltRelease | null>
  /**
   * Whether a port no shop holds yet may be given to a new one (the
   * `allocate` step; the port is the shop's for good after). Local: nothing
   * on this machine listens on it.
   */
  portUsable(port: number): Promise<boolean>
  /**
   * Where the control plane reaches the shop's backend (its plan document's
   * push, its health): a base URL, checked against the push policy
   * (`tenantApiUrlProblem`) before it is stored. Local: this machine's port.
   * Built from the target only, never from anything the shop said.
   */
  apiBaseUrl(t: ProvisionTarget): string
}

/** A provisioner's refusal or failure, as a code the run records (never a value). */
export class ProvisioningError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = "ProvisioningError"
  }
}
