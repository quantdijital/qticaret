import { lstat, mkdir, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { ProvisioningError } from "../provisioner"
import { ownEnvFile, readEnvFile, writeEnvFile } from "../local/env-file"
import type { DockerShop } from "./names"
import { mergeShopEnv } from "./shop-env"

/**
 * A Docker shop's store (F16.4): `<state>/shops/<no>/.env` (0600) and its
 * `logs/`, in 0700 folders the control plane alone owns, written and read
 * with the local store's private-file code (no link followed, refused when
 * anyone else could read it). Its backups beside it: `<state>/backups/<no>/`.
 */
export class DockerStore {
  constructor(
    private readonly stateDir: string,
    private readonly sharedEnvFile: string | null,
    /** The control plane's own values for every shop (shop-env.ts `platformShopEnv`). */
    private readonly platformEnv: Record<string, string> = {}
  ) {}

  paths(shop: DockerShop) {
    const dir = join(this.stateDir, "shops", shop.shop_no)
    const backups = join(this.stateDir, "backups")
    return {
      dir,
      envFile: join(dir, ".env"),
      logDir: join(dir, "logs"),
      backupDir: join(backups, shop.shop_no),
      backupRecipients: join(backups, "recipients.txt"),
    }
  }

  async exists(shop: DockerShop): Promise<boolean> {
    return (await ownEnvFile(this.paths(shop).envFile, shop.tenant_id)) !== null
  }

  /** The shop's own store; refused when there is none or it is another shop's. */
  async read(shop: DockerShop): Promise<Record<string, string>> {
    const env = await ownEnvFile(this.paths(shop).envFile, shop.tenant_id)
    if (!env) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    return env
  }

  /** The store with the platform's shared settings (read afresh each time). */
  async env(shop: DockerShop): Promise<Record<string, string>> {
    const shared = this.sharedEnvFile ? await readEnvFile(this.sharedEnvFile) : {}
    if (shared === null) {
      throw new ProvisioningError("provisioning.docker_shared_env_missing")
    }
    return mergeShopEnv(await this.read(shop), shared, this.platformEnv)
  }

  /** A new store only: a folder already there (any shop's, or none's) is not written into. */
  async write(shop: DockerShop, env: Record<string, string>): Promise<void> {
    const paths = this.paths(shop)
    await mkdir(dirname(paths.dir), { recursive: true, mode: 0o700 })
    try {
      // Review L6: the shop's folder made by this call alone (never recursive here)
      await mkdir(paths.dir, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new ProvisioningError("provisioning.foreign_shop")
      }
      throw error
    }
    await writeEnvFile(paths.envFile, env)
  }

  /** Whether there is a folder to remove; refused when it holds another shop's store. */
  async removable(shop: DockerShop): Promise<boolean> {
    const paths = this.paths(shop)
    if (!(await lstat(paths.dir).catch(() => null))) {
      return false
    }
    if (!(await ownEnvFile(paths.envFile, shop.tenant_id))) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    return true
  }

  async remove(shop: DockerShop): Promise<void> {
    await rm(this.paths(shop).dir, { recursive: true, force: true })
  }
}
