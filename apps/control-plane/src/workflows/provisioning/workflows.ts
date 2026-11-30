import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { provisioner } from "../../lib/provisioning/provider"
import { provisionStep } from "./step"
import type { RunInput } from "./step"
import {
  activateStep,
  apiUrlStep,
  healthStep,
  ownerInviteStep,
  planDocumentStep,
  resendInviteStep,
  startStep,
} from "./steps-launch"
import { allocateStep, bootstrapStep, databaseStep, migrateStep, secretsStep } from "./steps-setup"
import { sectorPackStep } from "./steps-pack"
import { sampleCatalogStep } from "./steps-samples"
import { presetStep, profileStep } from "./steps-shop"
import { contextOf } from "./target"
import { backupStep, releaseStep, upgradeStartStep, upgradeStopStep } from "./steps-upgrade"
import {
  closeFinishStep,
  closeStopStep,
  orderCountStep,
  removeCheckStep,
  removeDatabaseStep,
  removeFilesStep,
  removeStopStep,
} from "./steps-close"
import { removeEmailStep } from "./steps-email"
import { removeMailboxesStep } from "./steps-mailbox"
import { removeRecordsStep } from "./steps-remove"

/**
 * The provisioning workflows (adr/0061 §6.2, Ek C10). Each carries ids
 * only and keeps no record of itself (`store: false`): a shop's secrets
 * are made, written and dropped inside one step. The run and its steps
 * are recorded by the steps themselves (the `provisioning` module).
 */

const REMOVAL = [
  "remove_check",
  "remove_stop",
  "remove_database",
  "remove_files",
  "remove_email",
  "remove_mailboxes",
  "remove_records",
] as const

/** The steps of each kind of run, in order: the run's page lists them before they start. */
export const RUN_STEPS = {
  create: [
    "allocate",
    "secrets",
    "database",
    "migrate",
    "bootstrap",
    "profile",
    "sector_pack",
    "preset",
    "sample_catalog",
    "plan_document",
    "start",
    "health",
    "api_url",
    "owner_invite",
    "activate",
  ],
  start: ["start", "health", "api_url"],
  stop: ["stop"],
  invite: ["resend_invite"],
  // C12: "Paketi yeniden uygula": the setup's own step, alone
  apply_pack: ["sector_pack"],
  // Audit 3.2: "Şimdi yedekle"
  backup: ["backup"],
  // Audit 3.1: "Sürümü yükselt": checked, backed up, stopped, migrated, started, healthy
  upgrade: ["release", "backup", "upgrade_stop", "migrate", "upgrade_start", "health"],
  // F16.11: "Mağazayı kapat": the final backup, its orders counted, stopped, closed with its retention window
  close: ["backup", "order_count", "close_stop", "close_finish"],
  // F16.11: "Kurulumu kaldır" (never live) and "Kalıcı sil" (closed, past its window)
  remove: REMOVAL,
  purge: REMOVAL,
} as const

export type RunKind = keyof typeof RUN_STEPS

/** A shop set up, or set up again: every step skips what is there. */
export const provisionShopWorkflow = createWorkflow(
  { name: "cp-provisioning-create", store: false },
  (input: WorkflowData<RunInput>) => {
    allocateStep(input)
    secretsStep(input)
    databaseStep(input)
    migrateStep(input)
    bootstrapStep(input)
    profileStep(input)
    sectorPackStep(input)
    presetStep(input)
    sampleCatalogStep(input)
    planDocumentStep(input)
    startStep(input)
    healthStep(input)
    apiUrlStep(input)
    ownerInviteStep(input)
    activateStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/** The shop's backend started again (its address stays): undone, stopped. */
export const startShopWorkflow = createWorkflow(
  { name: "cp-provisioning-start", store: false },
  (input: WorkflowData<RunInput>) => {
    startStep(input)
    healthStep(input)
    apiUrlStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/** The shop's backend stopped: only a process the provisioner started for it. */
const stopStep = provisionStep("stop", async (input, container) => {
  const { target } = await contextOf(container, input.tenant_id)
  if (!(await provisioner().probe(target)).running) {
    return { status: "skipped", created: false, output: { running: false } }
  }
  await provisioner().stop(target)
  return { status: "succeeded", created: false, output: { running: false } }
})

export const stopShopWorkflow = createWorkflow(
  { name: "cp-provisioning-stop", store: false },
  (input: WorkflowData<RunInput>) => {
    stopStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/** The owner's invitation sent again (a new link; the shop voids the old one). */
export const inviteOwnerWorkflow = createWorkflow(
  { name: "cp-provisioning-invite", store: false },
  (input: WorkflowData<RunInput>) => {
    resendInviteStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/**
 * The shop's sector pack applied again (C12): the setup's step alone, on
 * a shop already set up. It only adds what the shop never had.
 */
export const applyPackWorkflow = createWorkflow(
  { name: "cp-provisioning-apply-pack", store: false },
  (input: WorkflowData<RunInput>) => {
    sectorPackStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/** Audit 3.2: the shop's backup, alone. */
export const backupShopWorkflow = createWorkflow(
  { name: "cp-provisioning-backup", store: false },
  (input: WorkflowData<RunInput>) => {
    backupStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/**
 * Audit 3.1: the shop moved to its target release. Backup first; a
 * failure stops the run at its step with its code, nothing undone (the
 * backup is the way back; see steps-upgrade.ts).
 */
export const upgradeShopWorkflow = createWorkflow(
  { name: "cp-provisioning-upgrade", store: false },
  (input: WorkflowData<RunInput>) => {
    releaseStep(input)
    backupStep(input)
    upgradeStopStep(input)
    migrateStep(input)
    upgradeStartStep(input)
    healthStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/**
 * F16.11: "Mağazayı kapat". The shop is `closing` already (the route moved
 * it, so its storefront answers as a suspended one's): its final backup,
 * then stopped, then `closed`. A failure leaves it `closing`, said why;
 * the same action runs it again.
 */
export const closeShopWorkflow = createWorkflow(
  { name: "cp-provisioning-close", store: false },
  (input: WorkflowData<RunInput>) => {
    backupStep(input)
    orderCountStep(input)
    closeStopStep(input)
    closeFinishStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

/** F16.11: a setup that never went live removed, or a closed shop's data deleted for good. */
export const removeShopWorkflow = createWorkflow(
  { name: "cp-provisioning-remove", store: false },
  (input: WorkflowData<RunInput>) => {
    removeCheckStep(input)
    removeStopStep(input)
    removeDatabaseStep(input)
    removeFilesStep(input)
    removeEmailStep(input)
    removeMailboxesStep(input)
    removeRecordsStep(input)
    return new WorkflowResponse({ run_id: input.run_id })
  }
)

export const WORKFLOW_OF = {
  create: provisionShopWorkflow,
  start: startShopWorkflow,
  stop: stopShopWorkflow,
  invite: inviteOwnerWorkflow,
  apply_pack: applyPackWorkflow,
  backup: backupShopWorkflow,
  upgrade: upgradeShopWorkflow,
  close: closeShopWorkflow,
  remove: removeShopWorkflow,
  purge: removeShopWorkflow,
} as const
